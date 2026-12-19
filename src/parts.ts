import type { TriMesh } from './geometry';
import { cellAt, edgeAt, indexOf, inGrid, type Grid, type Vec3 } from './voxels';

/** Zusammenhängende Voxel einer Farbe. Wird als ein Stück gedruckt. */
export interface Part {
  color: string;
  cells: Vec3[];
  /** Außenmaße in mm. */
  size: Vec3;
}

export interface Issue {
  kind: 'floating' | 'jammed';
  part: Part;
  /** Zu markierende Voxel. */
  cells: Vec3[];
}

/** Strecke zwischen zwei benachbarten Gitterpunkten. */
export type Seam = [Vec3, Vec3];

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

/** Das Raster ist so breit wie die Sockeloberseite, die unterste Schicht liegt also immer auf. */
export const restsOnBase = (cell: Readonly<Vec3>) => cell[2] === 0;

function sizeOf(cells: readonly Vec3[], cell: number): Vec3 {
  const min: Vec3 = [...cells[0]];
  const max: Vec3 = [...cells[0]];
  for (const c of cells) {
    for (let a = 0; a < 3; a++) {
      min[a] = Math.min(min[a], c[a]);
      max[a] = Math.max(max[a], c[a]);
    }
  }
  return max.map((v, a) => (v - min[a] + 1) * cell) as Vec3;
}

/**
 * Kanten, an denen sich zwei Zellen des Teils nur diagonal berühren. Dort hätte das Netz
 * keine Dicke, etwa zwischen zwei diagonal benachbarten Vertiefungen.
 */
export function seamsOf(cells: readonly Vec3[]): Seam[] {
  const own = new Set(cells.map(indexOf));
  const has = (cell: Readonly<Vec3>) => inGrid(cell) && own.has(indexOf(cell));
  const seams: Seam[] = [];
  for (const cell of cells) {
    for (let axis = 0; axis < 3; axis++) {
      const [u, v] = [(axis + 1) % 3, (axis + 2) % 3];
      // Nur in +u suchen, sonst käme jedes Paar doppelt vor.
      for (const side of [-1, 1]) {
        const step = (du: number, dv: number) =>
          cell.map((x, a) => x + (a === u ? du : a === v ? dv : 0)) as Vec3;
        if (!has(step(1, side)) || has(step(1, 0)) || has(step(0, side))) continue;
        const from = step(1, side === 1 ? 1 : 0);
        seams.push([from, from.map((x, a) => x + Number(a === axis)) as Vec3]);
      }
    }
  }
  return seams;
}

export function analyze(
  entries: Iterable<readonly [Vec3, string]>, grid: Grid,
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
    part.size = sizeOf(part.cells, grid.cell);
    found.push(part);
  }

  // Vom Sockel aus über Kontaktflächen von Teil zu Teil.
  const attached = new Set(found.filter((p) => p.cells.some(restsOnBase)));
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
    if (!attached.has(part)) issues.push({ kind: 'floating', part, cells: part.cells });
  }
  return { parts, issues };
}

/**
 * Geschlossenes Netz der Voxel eines Teils in mm, an seinem Platz in der Figur.
 * Benachbarte Flächen teilen sich ihre Eckpunkte. Nur für Teile ohne seamsOf geschlossen.
 */
export function meshPart(part: Part, grid: Grid): TriMesh {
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
      positions.push(...p.map((v, a) => edgeAt(grid, a, v)));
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
