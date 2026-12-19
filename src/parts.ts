import type { TriMesh } from './geometry';
import type { BaseDims } from './params';
import { CELL, cellAt, GRID, indexOf, inGrid, ORIGIN, type Vec3 } from './voxels';

/** Zusammenhängende Voxel einer Farbe. Wird als ein Stück gedruckt. */
export interface Part {
  color: string;
  cells: Vec3[];
  /** Außenmaße in mm. */
  size: Vec3;
}

export interface Issue {
  kind: 'edge' | 'floating' | 'jammed';
  part: Part;
  /** Zu markierende Voxel. */
  cells: Vec3[];
}

export interface Analysis {
  /** Vom Sockel aus nach außen sortiert. */
  parts: Part[];
  issues: Issue[];
}

export const NEIGHBORS: readonly Vec3[] = [
  [1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1],
];
export const add = (a: Readonly<Vec3>, b: Readonly<Vec3>): Vec3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const neighbors = (cell: Readonly<Vec3>) => NEIGHBORS.map((n) => add(cell, n)).filter(inGrid);

/** Liegt die Zelle vollständig auf der Sockeloberseite auf? */
export function restsOnBase([x, y, z]: Readonly<Vec3>, base: BaseDims): boolean {
  const margin = (GRID[0] - base.topSize / CELL) / 2;
  return z === 0 && [x, y].every((v) => v >= margin && v + 1 <= GRID[0] - margin);
}

function bounds(cells: readonly Vec3[]) {
  const min: Vec3 = [...cells[0]];
  const max: Vec3 = [...cells[0]];
  for (const c of cells) {
    for (let a = 0; a < 3; a++) {
      min[a] = Math.min(min[a], c[a]);
      max[a] = Math.max(max[a], c[a]);
    }
  }
  return { min, size: max.map((v, a) => (v - min[a] + 1) * CELL) as Vec3 };
}

/** Sind die in mask gesetzten Zellen eines 2×2×2-Blocks über Flächen verbunden? */
function connected(mask: number): boolean {
  if (mask === 0) return true;
  let seen = mask & -mask;
  for (;;) {
    let next = seen;
    for (let i = 0; i < 8; i++) {
      if (seen & (1 << i)) for (const bit of [1, 2, 4]) next |= mask & (1 << (i ^ bit));
    }
    if (next === seen) return seen === mask;
    seen = next;
  }
}

/**
 * Voxel an Stellen, an denen die Oberfläche des Teils sich nur an einer Kante oder
 * Ecke berührt. Geprüft wird jeder Gitterpunkt: Die belegten und die leeren der acht
 * umliegenden Zellen müssen jeweils über Flächen zusammenhängen.
 */
function edgeContacts(cells: readonly Vec3[]): Vec3[] {
  const own = new Set(cells.map(indexOf));
  const bad = new Set<number>();
  const checked = new Set<string>();
  for (const cell of cells) {
    for (let corner = 0; corner < 8; corner++) {
      const start = cell.map((v, a) => v - ((corner >> a) & 1)) as Vec3;
      const key = start.join();
      if (checked.has(key)) continue;
      checked.add(key);
      const around = Array.from({ length: 8 }, (_, i) =>
        start.map((v, a) => v + ((i >> a) & 1)) as Vec3);
      let mask = 0;
      around.forEach((c, i) => { if (inGrid(c) && own.has(indexOf(c))) mask |= 1 << i; });
      if (connected(mask) && connected(~mask & 255)) continue;
      around.forEach((c, i) => { if (mask & (1 << i)) bad.add(indexOf(c)); });
    }
  }
  return [...bad].map(cellAt);
}

export function analyze(
  entries: Iterable<readonly [Vec3, string]>, base: BaseDims,
): Analysis {
  const colors = new Map<number, string>();
  for (const [cell, color] of entries) colors.set(indexOf(cell), color);

  const found: Part[] = [];
  const owner = new Map<number, Part>();
  for (const [start, color] of colors) {
    if (owner.has(start)) continue;
    const part: Part = { color, cells: [cellAt(start)], size: [0, 0, 0] };
    owner.set(start, part);
    // Die Liste wächst während des Durchlaufs, bis das Teil vollständig ist.
    for (const cell of part.cells) {
      for (const next of neighbors(cell)) {
        const i = indexOf(next);
        if (colors.get(i) !== color || owner.has(i)) continue;
        owner.set(i, part);
        part.cells.push(next);
      }
    }
    part.size = bounds(part.cells).size;
    found.push(part);
  }

  // Vom Sockel aus über Kontaktflächen von Teil zu Teil.
  const attached = new Set(found.filter((p) => p.cells.some((c) => restsOnBase(c, base))));
  for (const part of attached) {
    for (const cell of part.cells) {
      for (const next of neighbors(cell)) {
        const other = owner.get(indexOf(next));
        if (other) attached.add(other);
      }
    }
  }

  const floating = found.filter((p) => !attached.has(p));
  const parts = [...attached, ...floating];
  const issues: Issue[] = [];
  for (const part of parts) {
    const cells = edgeContacts(part.cells);
    if (cells.length) issues.push({ kind: 'edge', part, cells });
    if (!attached.has(part)) issues.push({ kind: 'floating', part, cells: part.cells });
  }
  return { parts, issues };
}

/**
 * Geschlossenes Netz der Voxel eines Teils in mm, an seinem Platz in der Figur.
 * Benachbarte Flächen teilen sich ihre Eckpunkte.
 */
export function meshPart(part: Part): TriMesh {
  const own = new Set(part.cells.map(indexOf));
  const positions: number[] = [];
  const indices: number[] = [];
  const known = new Map<string, number>();
  const vertex = (p: Vec3) => {
    const key = p.join();
    let i = known.get(key);
    if (i === undefined) {
      i = known.size;
      known.set(key, i);
      positions.push(...p.map((v, a) => ORIGIN[a] + v * CELL));
    }
    return i;
  };
  for (const cell of part.cells) {
    for (const normal of NEIGHBORS) {
      const next = add(cell, normal);
      if (inGrid(next) && own.has(indexOf(next))) continue;
      const axis = normal.findIndex((v) => v !== 0);
      const corner = (u: number, v: number) => {
        const p: Vec3 = [...cell];
        if (normal[axis] > 0) p[axis]++;
        p[(axis + 1) % 3] += u;
        p[(axis + 2) % 3] += v;
        return vertex(p);
      };
      const quad = [corner(0, 0), corner(1, 0), corner(1, 1), corner(0, 1)];
      if (normal[axis] < 0) quad.reverse();
      indices.push(quad[0], quad[1], quad[2], quad[0], quad[2], quad[3]);
    }
  }
  return { positions: new Float32Array(positions), indices: new Uint32Array(indices) };
}

/** Dreht side nach unten und legt das Netz mittig auf z = 0 ab. */
export function layDown({ positions, indices }: TriMesh, side: Readonly<Vec3>): TriMesh {
  const axis = side.findIndex((v) => v !== 0);
  const [u, v] = [(axis + 1) % 3, (axis + 2) % 3];
  // Beide Fälle sind echte Drehungen, gespiegelt wird nie.
  const [order, sign] = side[axis] < 0 ? [[u, v, axis], 1] : [[v, u, axis], -1];
  const turned = positions.map((_, i) => {
    const a = i % 3;
    return positions[i - a + order[a]] * (a === 2 ? sign : 1);
  });
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  turned.forEach((p, i) => {
    min[i % 3] = Math.min(min[i % 3], p);
    max[i % 3] = Math.max(max[i % 3], p);
  });
  const origin = [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2, min[2]];
  return { positions: turned.map((p, i) => p - origin[i % 3]), indices };
}
