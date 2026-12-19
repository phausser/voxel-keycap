import type { Manifold, ManifoldToplevel } from 'manifold-3d';
import { axisOf, type Step } from './assembly';
import {
  BASE, JOINT, SEAM_GAP, STEM_TEST_VALUES, TOP_SIZES, type BaseDims, type Fit,
} from './params';
import { meshPart, seamsOf, type Part } from './parts';
import { edgeAt, type Vec3 } from './voxels';

export interface TriMesh {
  positions: Float32Array;
  indices: Uint32Array;
}

const CIRCLE = 48;
/** Überstand beim Schneiden, damit keine deckungsgleichen Flächen entstehen. */
const EPS = 0.1;

type Track = <T extends { delete(): void }>(obj: T) => T;

/** Führt build aus und gibt danach alle WASM-Objekte wieder frei. */
function toMesh(build: (t: Track) => Manifold): TriMesh {
  const owned: { delete(): void }[] = [];
  try {
    const mesh = build((obj) => {
      owned.push(obj);
      return obj;
    }).getMesh();
    if (mesh.numProp !== 3) throw new Error('Unerwartetes Netzformat');
    return {
      positions: mesh.vertProperties.slice(),
      indices: mesh.triVerts.slice(),
    };
  } finally {
    for (const obj of owned) obj.delete();
  }
}

function taperedBlock(
  m: ManifoldToplevel, t: Track, bottom: number, top: number, radius: number, height: number,
): Manifold {
  const core = t(m.CrossSection.square(bottom - 2 * radius, true));
  const outline = t(core.offset(radius, 'Round', 2, CIRCLE));
  return t(outline.extrude(height, 0, 0, top / bottom));
}

function crossCutter(m: ManifoldToplevel, t: Track, clearance: number): Manifold {
  const bar = (x: number, y: number, depth: number) =>
    t(t(m.Manifold.cube([x, y, depth + EPS], true)).translate(0, 0, (depth - EPS) / 2));
  const cross = (extra: number, depth: number) => {
    const g = 2 * (clearance + extra);
    return [
      bar(BASE.crossLength + g, BASE.crossThicknessHorizontal + g, depth),
      bar(BASE.crossThicknessVertical + g, BASE.crossLength + g, depth),
    ];
  };
  return t(m.Manifold.union([
    ...cross(0, BASE.slotDepth),
    ...cross(BASE.leadIn, BASE.leadInHeight),
  ]));
}

/** Sockel in druckfertiger Lage, Unterseite auf z = 0. */
export function buildBase(m: ManifoldToplevel, fit: Fit, dims: BaseDims): TriMesh {
  return toMesh((t) => {
    const B = { ...BASE, ...dims };
    const outer = taperedBlock(m, t, B.bottomSize, B.topSize, B.bottomRadius, B.height);

    const sizeAt = (z: number) =>
      B.bottomSize + ((B.topSize - B.bottomSize) * z) / B.height;
    const cavity = t(taperedBlock(
      m, t,
      sizeAt(-EPS) - 2 * B.wall, sizeAt(B.cavityHeight) - 2 * B.wall,
      0.8, B.cavityHeight + EPS,
    ).translate(0, 0, -EPS));
    const post = t(m.Manifold.cylinder(
      B.cavityHeight + EPS, B.postDiameter / 2, B.postDiameter / 2, CIRCLE));

    const holes = [-1, 1].map((side) =>
      t(t(m.Manifold.cylinder(
        B.pegHoleDepth + EPS, B.pegHoleDiameter / 2, B.pegHoleDiameter / 2, CIRCLE,
      )).translate(side * B.pegOffset, 0, B.height - B.pegHoleDepth)));

    const shell = t(outer.subtract(cavity));
    const solid = t(shell.add(post));
    return t(m.Manifold.difference([solid, crossCutter(m, t, fit.stem), ...holes]));
  });
}

/** Fünf Kreuzaufnahmen mit steigendem Spiel an einer Leiste. */
export function buildStemTest(m: ManifoldToplevel): TriMesh {
  return toMesh((t) => {
    const pitch = 9;
    const barBottom = 5;
    const barHeight = 2.5;
    const r = BASE.postDiameter / 2;
    const n = STEM_TEST_VALUES.length;
    const solids = [
      t(t(m.Manifold.cube([(n - 1) * pitch + 2 * r, 2 * r, barHeight], true))
        .translate(0, 0, barBottom + barHeight / 2)),
    ];
    const cuts: Manifold[] = [];
    STEM_TEST_VALUES.forEach((clearance, i) => {
      const x = (i - (n - 1) / 2) * pitch;
      solids.push(t(t(m.Manifold.cylinder(barBottom + EPS, r, r, CIRCLE)).translate(x, 0, 0)));
      cuts.push(t(crossCutter(m, t, clearance).translate(x, 0, 0)));
      for (let k = 0; k <= i; k++) {
        cuts.push(t(t(m.Manifold.cube([0.6, 2 * r + 1, 1.6], true))
          .translate(x + (k - i / 2) * 1.2, 0, barBottom + barHeight)));
      }
    });
    return t(t(m.Manifold.union(solids)).subtract(t(m.Manifold.union(cuts))));
  });
}

/** Platte mit zwei Zapfen für die Stecklöcher. Liegt druckfertig mit den Zapfen nach oben. */
export function buildPegTest(m: ManifoldToplevel, fit: Fit, base: BaseDims): TriMesh {
  return toMesh((t) => {
    const thickness = 2;
    const r = BASE.pegHoleDiameter / 2 - fit.peg;
    const plate = t(t(m.Manifold.cube([TOP_SIZES.tapered, TOP_SIZES.tapered, thickness], true))
      .translate(0, 0, thickness / 2));
    const pegs = [-1, 1].map((side) =>
      t(t(m.Manifold.cylinder(base.pegLength + EPS, r, r, CIRCLE))
        .translate(side * BASE.pegOffset, 0, thickness - EPS)));
    return t(m.Manifold.union([plate, ...pegs]));
  });
}

/** Zylinder von from bis to entlang out, gemessen ab center. */
function pin(
  m: ManifoldToplevel, t: Track, center: Vec3, out: Vec3, from: number, to: number, r: number,
): Manifold {
  const axis = axisOf(out);
  const upright = t(m.Manifold.cylinder(to - from, r, r, CIRCLE, true));
  const turned = axis === 2 ? upright
    : t(upright.rotate(axis === 1 ? 90 : 0, axis === 0 ? 90 : 0, 0));
  const middle = (from + to) / 2;
  return t(turned.translate(center.map((v, a) => v + out[a] * middle) as Vec3));
}

/**
 * Platz, den ein Teil auf seinem Weg an den schon eingesetzten Teilen vorbei braucht:
 * deren Zellen, quer zur Steckrichtung um das Spiel vergrößert und nach innen verlängert.
 */
function sideClearance(
  m: ManifoldToplevel, t: Track, { part, out }: Step, earlier: readonly Step[], gap: number,
  base: BaseDims,
): Manifold[] {
  if (gap <= 0) return [];
  const axis = axisOf(out);
  const sign = out[axis];
  const [u, v] = [(axis + 1) % 3, (axis + 2) % 3];
  const key = (a: number, b: number) => a * 100 + b;
  const near = new Set<number>();
  let lowest = Infinity;
  for (const c of part.cells) {
    lowest = Math.min(lowest, c[axis] * sign);
    for (const du of [-1, 0, 1]) for (const dv of [-1, 0, 1]) near.add(key(c[u] + du, c[v] + dv));
  }
  /** Äußerste Zelle je Spalte. */
  const columns = new Map<number, Vec3>();
  for (const cell of earlier.flatMap((s) => s.part.cells)) {
    const k = key(cell[u], cell[v]);
    if (!near.has(k) || cell[axis] * sign < lowest) continue;
    const known = columns.get(k);
    if (!known || known[axis] * sign < cell[axis] * sign) columns.set(k, cell);
  }
  const FAR = 100;
  const box = (min: Vec3, max: Vec3) =>
    t(t(m.Manifold.cube(max.map((x, a) => x - min[a]) as Vec3)).translate(min));
  const cuts = [...columns.values()].map((cell) => {
    const min = cell.map((x, a) => edgeAt(base, a, x) - (a === axis ? 0 : gap)) as Vec3;
    const max = cell.map((x, a) => edgeAt(base, a, x + 1) + (a === axis ? 0 : gap)) as Vec3;
    if (sign > 0) min[axis] = -FAR;
    else max[axis] = FAR;
    return box(min, max);
  });
  if (axis !== 2) {
    // Seitlich eingeschobene Teile gleiten über die Sockeloberseite.
    const half = base.topSize / 2;
    const min: Vec3 = [-half - gap, -half - gap, -1];
    const max: Vec3 = [half + gap, half + gap, gap];
    min[axis] = sign > 0 ? -FAR : -half;
    max[axis] = sign > 0 ? half : FAR;
    cuts.push(box(min, max));
  }
  return cuts;
}

/**
 * Voxelkörper eines Teils. Berühren sich Zellen nur an einer Kante, trennt sie dort eine
 * feine Fuge. Das Teil hält trotzdem, denn seine Zellen hängen immer über Flächen zusammen.
 */
function voxelBody(m: ManifoldToplevel, t: Track, part: Part, base: BaseDims): Manifold {
  const box = (from: Readonly<Vec3>, to: Readonly<Vec3>, grow = 0) => {
    const min = from.map((v, a) => edgeAt(base, a, v) - grow) as Vec3;
    const size = to.map((v, a) => edgeAt(base, a, v) + grow - min[a]) as Vec3;
    return t(t(m.Manifold.cube(size)).translate(min));
  };
  const seams = seamsOf(part.cells);
  if (!seams.length) {
    const raw = meshPart(part, base);
    return t(new m.Manifold(new m.Mesh({
      numProp: 3, vertProperties: raw.positions, triVerts: raw.indices,
    })));
  }
  // Ein gemeinsames Netz wäre an den Kanten nicht geschlossen, deshalb aus Quadern.
  const cells = new Set(part.cells.map((c) => c.join()));
  const rows = part.cells.filter(([x, y, z]) => !cells.has([x - 1, y, z].join())).map((start) => {
    const end = [...start] as Vec3;
    while (cells.has(end.join())) end[0]++;
    return box(start, [end[0], end[1] + 1, end[2] + 1]);
  });
  const gaps = seams.map(([from, to]) => box(from, to, SEAM_GAP));
  return t(m.Manifold.difference([t(m.Manifold.union(rows)), ...gaps]));
}

/** Alle Teile mit Zapfen, Löchern und Spiel, an ihrem Platz in der Figur. */
export function buildParts(
  m: ManifoldToplevel, steps: readonly Step[], fit: Fit, base: BaseDims,
): TriMesh[] {
  return steps.map((step, i) => toMesh((t) => {
    const voxels = voxelBody(m, t, step.part, base);
    const gaps = sideClearance(m, t, step, steps.slice(0, i), fit.peg, base);
    const body = gaps.length ? t(voxels.subtract(t(m.Manifold.union(gaps)))) : voxels;
    const pegs = step.pegs.map(({ center, host }) => {
      const [diameter, length] = host
        ? [JOINT.holeDiameter, JOINT.pegLength] : [BASE.pegHoleDiameter, base.pegLength];
      return pin(m, t, center, step.out, -length, base.cell / 2, diameter / 2 - fit.peg);
    });
    const holes = steps.flatMap((other) => other.pegs
      .filter((peg) => peg.host === step.part)
      .map((peg) => pin(
        m, t, peg.center, other.out, -JOINT.holeDepth, EPS, JOINT.holeDiameter / 2)));
    const solid = pegs.length ? t(m.Manifold.union([body, ...pegs])) : body;
    return holes.length ? t(m.Manifold.difference([solid, ...holes])) : solid;
  }));
}
