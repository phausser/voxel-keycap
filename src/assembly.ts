import { BASE, DEFAULT_FIT, JOINT, type BaseDims } from './params';
import { add, NEIGHBORS, restsOnBase, type Part } from './parts';
import { edgeAt, indexOf, inGrid, type Vec3 } from './voxels';

export interface Peg {
  /** Mitte des Zapfens auf der Auflagefläche in mm. */
  center: Vec3;
  /** Teil mit dem Loch; null = Sockel. */
  host: Part | null;
}

/** Ein Teil der Montage. */
export interface Step {
  part: Part;
  /** Richtung, in der sich das Teil abziehen lässt. Eingesteckt wird entgegengesetzt. */
  out: Vec3;
  pegs: Peg[];
  joint: 'peg' | 'pocket' | 'glue';
  /** Hat beim Einsetzen noch keine Verbindung zum Sockel. */
  loose: boolean;
  /** Verschiebung in der Explosionsansicht, in Schritten. */
  offset: Vec3;
}

export interface Assembly {
  /** In Montagereihenfolge. */
  steps: Step[];
  /** Teile, die sich nicht einzeln einsetzen lassen. */
  jammed: Part[];
}

const UP: Readonly<Vec3> = [0, 0, 1];
/** Nach unten kann kein Teil heraus, dort ist der Sockel. */
const EXITS = [UP, ...NEIGHBORS.filter((n) => n[2] === 0)];

const negate = (v: Readonly<Vec3>) => v.map((x) => 0 - x) as Vec3;
const dot = (a: Readonly<Vec3>, b: Readonly<Vec3>) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const distance = (a: Peg, b: Peg) => Math.hypot(...a.center.map((v, i) => v - b.center[i]));
export const axisOf = (v: Readonly<Vec3>) => v.findIndex((x) => x !== 0);

interface Candidate {
  peg: Peg;
  /** Zellen im Gegenstück, die das Loch samt Wand und Boden braucht. */
  needs: number[];
}

/**
 * Zerlegt die Figur rückwärts: Es wird immer ein Teil entfernt, dessen Weg nach außen
 * frei ist. Ein freier Weg bleibt frei, deshalb führt jede Wahl zum Ziel; bevorzugt
 * werden Teile, die den Rest nicht abtrennen, und Richtungen mit Zapfen.
 */
export function planAssembly(parts: readonly Part[], base: BaseDims): Assembly {
  const owner = new Map<number, Part>();
  for (const part of parts) for (const cell of part.cells) owner.set(indexOf(cell), part);
  const at = (cell: Readonly<Vec3>) => (inGrid(cell) ? owner.get(indexOf(cell)) : undefined);

  const touching = new Map<Part, Set<Part>>();
  for (const part of parts) {
    const set = new Set<Part>();
    for (const cell of part.cells) {
      for (const n of NEIGHBORS) {
        const other = at(add(cell, n));
        if (other && other !== part) set.add(other);
      }
    }
    touching.set(part, set);
  }
  const onBase = new Set(parts.filter((p) => p.cells.some(restsOnBase)));

  /** Zellen, in denen schon ein Loch sitzt. */
  const reserved = new Set<number>();

  /** Ein Teil, das den Weg nach außen versperrt. */
  const blocker = (part: Part, out: Readonly<Vec3>): Part | null => {
    for (const cell of part.cells) {
      for (let c = add(cell, out); inGrid(c); c = add(c, out)) {
        const other = at(c);
        if (other && other !== part) return other;
      }
    }
    return null;
  };

  const basePegs = (part: Part, out: Readonly<Vec3>): Peg[] => {
    if (out[2] !== 1) return [];
    const r = BASE.pegHoleDiameter / 2;
    /** Zellen, die den Abschnitt schneiden; bloßes Berühren am Rand zählt nicht. */
    const span = (from: number, to: number) => {
      const [first, last] = [from + 1e-6, to - 1e-6]
        .map((v) => Math.floor((v + base.topSize / 2) / base.cell));
      return Array.from({ length: last - first + 1 }, (_, i) => first + i);
    };
    return [-1, 1].map((side) => side * BASE.pegOffset).filter((x) => {
      return span(x - r, x + r).every((cx) => span(-r, r).every((cy) => at([cx, cy, 0]) === part));
    }).map((x) => ({ center: [x, 0, 0], host: null }));
  };

  /** So viele Zellen braucht ein Loch mit seiner Wand in der Breite und mit Boden in der Tiefe. */
  const cellsFor = (mm: number) => Math.ceil(mm / base.cell - 1e-9);
  const across = cellsFor(JOINT.holeDiameter + 2 * (JOINT.wall + DEFAULT_FIT.peg));
  const deep = cellsFor(JOINT.holeDepth + JOINT.wall);

  /** Mögliche Zapfen: genug Auflage und darunter genug Material im selben Gegenstück. */
  const candidates = (part: Part, out: Readonly<Vec3>): Candidate[] => {
    const axis = axisOf(out);
    const [u, v] = [1, 2].map((i) => [0, 1, 2].map((a) => Number(a === (axis + i) % 3)) as Vec3);
    const down = negate(out);
    const result: Candidate[] = [];
    for (const cell of part.cells) {
      const host = at(add(cell, down));
      if (!host || host === part) continue;
      const move = (c: Readonly<Vec3>, by: Readonly<Vec3>, n: number) =>
        c.map((x, a) => x + by[a] * n) as Vec3;
      const square = Array.from({ length: across * across }, (_, i) =>
        move(move(cell, u, i % across), v, Math.floor(i / across)));
      const block = Array.from({ length: deep }, (_, i) =>
        square.map((c) => move(c, down, i + 1))).flat();
      if (!square.every((c) => at(c) === part)) continue;
      if (!block.every((c) => at(c) === host && !reserved.has(indexOf(c)))) continue;
      const center = cell.map((x, a) =>
        edgeAt(base, a, a === axis ? x + Number(out[a] < 0) : x + across / 2)) as Vec3;
      result.push({ peg: { center, host }, needs: block.map(indexOf) });
    }
    return result;
  };

  /** Höchstens zwei Zapfen, möglichst weit auseinander gegen Verdrehen. */
  const choosePegs = (part: Part, out: Readonly<Vec3>): Peg[] => {
    const fixed = basePegs(part, out);
    if (fixed.length === 2) return fixed;
    const all = candidates(part, out);
    if (!all.length) return fixed;
    let best: Candidate[] = [];
    if (fixed.length) {
      best = [all.reduce((a, b) => (distance(b.peg, fixed[0]) > distance(a.peg, fixed[0]) ? b : a))];
    } else {
      let width = 0;
      for (const [i, a] of all.entries()) {
        for (const b of all.slice(i + 1)) {
          const d = distance(a.peg, b.peg);
          if (d <= width || a.needs.some((c) => b.needs.includes(c))) continue;
          width = d;
          best = [a, b];
        }
      }
      if (!best.length) {
        const center = [0, 1, 2].map((a) =>
          all.reduce((sum, c) => sum + c.peg.center[a], 0) / all.length) as Vec3;
        const middle: Peg = { center, host: null };
        best = [all.reduce((a, b) => (distance(b.peg, middle) < distance(a.peg, middle) ? b : a))];
      }
    }
    for (const c of best) c.needs.forEach((cell) => reserved.add(cell));
    return [...fixed, ...best.map((c) => c.peg)];
  };

  /** Ist das Teil quer zur Steckrichtung von allen vier Seiten gehalten? */
  const inPocket = (part: Part, out: Readonly<Vec3>) =>
    NEIGHBORS.filter((n) => dot(n, out) === 0).every((side) => part.cells.some((cell) => {
      if (side[2] === -1 && restsOnBase(cell)) return true;
      const other = at(add(cell, side));
      return other !== undefined && other !== part;
    }));

  const jointOf = (part: Part, out: Readonly<Vec3>): Step['joint'] => {
    if (basePegs(part, out).length || candidates(part, out).length) return 'peg';
    return inPocket(part, out) ? 'pocket' : 'glue';
  };

  const remaining = new Set(parts);

  /** Vom Sockel aus erreichbare Teile und solche, deren Wegfall andere abtrennt. */
  const support = () => {
    const depth = new Map<Part, number>();
    const cut = new Set<Part>();
    const visit = (part: Part, level: number): number => {
      depth.set(part, level);
      let low = onBase.has(part) ? 0 : level;
      for (const next of touching.get(part)!) {
        if (!remaining.has(next)) continue;
        const known = depth.get(next);
        const reach = known ?? visit(next, level + 1);
        if (known === undefined && reach >= level) cut.add(part);
        low = Math.min(low, reach);
      }
      return low;
    };
    for (const part of remaining) if (onBase.has(part) && !depth.has(part)) visit(part, 1);
    return { attached: depth, cut };
  };

  /** Beste Richtung eines Teils, ohne Rücksicht auf den Halt der übrigen. */
  interface Option { out: Readonly<Vec3>; joint: Step['joint']; score: number }
  const options = new Map<Part, Option | null>();
  const forget = (part: Part) => {
    options.delete(part);
    for (const other of touching.get(part)!) options.delete(other);
  };
  /** Versperrte Richtungen. Neu geprüft wird erst, wenn das versperrende Teil weg ist. */
  const blocked = new Map<Part, (Part | null | undefined)[]>(parts.map((p) => [p, []]));
  /** Wer wartet darauf, dass ein Teil verschwindet? */
  const waiting = new Map<Part, Part[]>(parts.map((p) => [p, []]));

  const optionOf = (part: Part): Option | null => {
    const known = options.get(part);
    if (known !== undefined) return known;
    let best: Option | null = null;
    const walls = blocked.get(part)!;
    EXITS.forEach((out, i) => {
      const wall = walls[i];
      if (wall === undefined || (wall && !remaining.has(wall))) {
        walls[i] = blocker(part, out);
        if (walls[i]) waiting.get(walls[i]!)!.push(part);
      }
      if (walls[i]) return;
      const joint = jointOf(part, out);
      const score = { peg: 4, pocket: 2, glue: 0 }[joint] + Number(out === UP);
      if (!best || score > best.score) best = { out, joint, score };
    });
    options.set(part, best);
    return best;
  };

  const order = [...parts].reverse();
  const removed: Step[] = [];
  while (remaining.size) {
    const { attached, cut } = support();
    let best: (Option & { part: Part }) | null = null;
    let bestScore = -1;
    // Bei Gleichstand zuerst die äußeren Teile.
    for (const part of order) {
      if (!remaining.has(part)) continue;
      const option = optionOf(part);
      if (!option) continue;
      const score = option.score + (cut.has(part) ? 0 : 8);
      if (score > bestScore) {
        best = { ...option, part };
        bestScore = score;
      }
    }
    if (!best) break;
    const { part, out, joint } = best;
    const pegs = choosePegs(part, out);
    removed.push({
      part, out: [...out], pegs, joint, loose: !attached.has(part), offset: [0, 0, 0],
    });
    remaining.delete(part);
    for (const cell of part.cells) owner.delete(indexOf(cell));
    forget(part);
    for (const other of waiting.get(part)!) options.delete(other);
    for (const { host } of pegs) if (host) forget(host);
  }

  const steps = removed.reverse();
  // Jedes Teil wandert mit dem Teil mit, auf dem es sitzt, und dazu einen Schritt weiter.
  const placed = new Map<Part, Vec3>();
  for (const step of steps) {
    let from: Vec3 = [0, 0, 0];
    let far = onBase.has(step.part) ? 0 : -Infinity;
    for (const other of touching.get(step.part)!) {
      const offset = placed.get(other);
      if (!offset || dot(offset, step.out) <= far) continue;
      from = offset;
      far = dot(offset, step.out);
    }
    step.offset = add(from, step.out);
    placed.set(step.part, step.offset);
  }
  return { steps, jammed: [...remaining] };
}

/**
 * Seite des Teils, die auf dem Druckbett liegt: möglichst wenig Überhang, dann
 * möglichst viel Auflage, sonst die Lage in der Figur.
 */
export function printSide({ part, out, pegs }: Step): Vec3 {
  const own = new Set(part.cells.map(indexOf));
  let best: Vec3 = [0, 0, -1];
  let bestScore = Infinity;
  for (const side of [best, ...NEIGHBORS.filter((n) => n[2] !== -1)]) {
    const level = Math.max(...part.cells.map((c) => dot(c, side)));
    let bed = 0;
    let overhang = 0;
    for (const cell of part.cells) {
      const next = add(cell, side);
      if (inGrid(next) && own.has(indexOf(next))) continue;
      if (dot(cell, side) === level) bed++;
      else overhang++;
    }
    if (pegs.length) {
      const along = dot(out, side);
      // Zapfen nach unten heben das ganze Teil vom Bett, seitliche hängen frei.
      if (along < 0) {
        overhang += bed;
        bed = 0;
      } else if (along === 0) overhang += pegs.length;
    }
    const score = overhang * 1000 - bed;
    if (score < bestScore) {
      bestScore = score;
      best = [...side];
    }
  }
  return best;
}
