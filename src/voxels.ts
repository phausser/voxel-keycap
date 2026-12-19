import { COUNTS, FIGURE_HEIGHT, TOP_SIZES, type BaseDims } from './params';

export type Vec3 = [number, number, number];

/** Größtes mögliches Raster. Der Index einer Zelle hängt nicht von der Voxelanzahl ab. */
const MAX_COUNT = Math.max(...COUNTS);
export const MAX_GRID: Readonly<Vec3> = [
  MAX_COUNT, MAX_COUNT, Math.floor((FIGURE_HEIGHT * MAX_COUNT) / Math.min(...Object.values(TOP_SIZES))),
];

/** Größe des aktuellen Rasters. */
export type GridSize = Pick<BaseDims, 'count' | 'layers'>;
/** Raster mit Maßen in mm. */
export type Grid = Pick<BaseDims, 'count' | 'layers' | 'cell' | 'topSize'>;

/**
 * Lage der Zellgrenze i entlang einer Achse in mm; z = 0 ist die Oberseite des Sockels.
 * Gerundet wie im Netz, damit gemeinsame Flächen verschiedener Körper exakt gleich liegen.
 */
export const edgeAt = (grid: Grid, axis: number, i: number) =>
  Math.fround(i * grid.cell - (axis === 2 ? 0 : grid.topSize / 2));

export type Mode = 'draw' | 'erase' | 'paint';
/** Farb-ID oder null für leer. */
export type Cell = string | null;

const CELL_COUNT = MAX_GRID[0] * MAX_GRID[1] * MAX_GRID[2];
const HISTORY_LIMIT = 500;

export const indexOf = ([x, y, z]: Readonly<Vec3>) => x + MAX_GRID[0] * (y + MAX_GRID[1] * z);

export const cellAt = (i: number): Vec3 => [
  i % MAX_GRID[0],
  Math.floor(i / MAX_GRID[0]) % MAX_GRID[1],
  Math.floor(i / (MAX_GRID[0] * MAX_GRID[1])),
];

/** Hat die Zelle einen gültigen Index? Ob sie im aktuellen Raster liegt, sagt inside. */
export const inGrid = (c: Readonly<Vec3>) => c.every((v, a) => v >= 0 && v < MAX_GRID[a]);

export const inside = (c: Readonly<Vec3>, { count, layers }: GridSize) =>
  c.every((v, a) => v >= 0 && v < (a === 2 ? layers : count));

/** Spiegelt links/rechts. */
export const mirrorCell = ([x, y, z]: Readonly<Vec3>, count: number): Vec3 => [count - 1 - x, y, z];

/**
 * Überträgt eine Figur in ein anderes Raster. Sie bleibt möglichst mittig; null, wenn sie
 * dort zu breit oder zu hoch ist.
 */
export function refit(
  entries: readonly [Vec3, string][], from: GridSize, to: GridSize,
): [Vec3, string][] | null {
  const shift = [0, 1].map((a) => {
    const used = entries.map(([c]) => c[a]);
    const low = -Math.min(...used);
    const high = to.count - 1 - Math.max(...used);
    return Math.max(low, Math.min(high, Math.trunc((to.count - from.count) / 2)));
  });
  const moved = entries.map(([[x, y, z], color]): [Vec3, string] =>
    [[x + shift[0], y + shift[1], z], color]);
  return moved.every(([cell]) => inside(cell, to)) ? moved : null;
}

interface Change {
  index: number;
  before: Cell;
  after: Cell;
}

export class VoxelModel {
  private cells: Cell[] = Array.from({ length: CELL_COUNT }, () => null);
  private size: GridSize = { count: MAX_GRID[0], layers: MAX_GRID[2] };
  private stroke: Map<number, Change> | null = null;
  private undoStack: Change[][] = [];
  private redoStack: Change[][] = [];

  get(cell: Readonly<Vec3>): Cell {
    return inGrid(cell) ? this.cells[indexOf(cell)] : null;
  }

  snapshot(): readonly Cell[] {
    return this.cells.slice();
  }

  *entries(): Generator<[Vec3, string]> {
    for (let i = 0; i < CELL_COUNT; i++) {
      const color = this.cells[i];
      if (color !== null) yield [cellAt(i), color];
    }
  }

  /** Ersetzt die ganze Figur und leert den Verlauf. */
  load(entries: Iterable<readonly [Readonly<Vec3>, string]>, size: GridSize) {
    this.size = { count: size.count, layers: size.layers };
    this.cells.fill(null);
    for (const [cell, color] of entries) this.cells[indexOf(cell)] = color;
    this.stroke = null;
    this.undoStack = [];
    this.redoStack = [];
  }

  /** Beginnt einen Zug. Alle Änderungen bis commit sind ein Undo-Schritt. */
  begin() {
    this.commit();
    this.stroke = new Map();
  }

  apply(mode: Mode, cells: readonly Vec3[], color: string) {
    if (!this.stroke) throw new Error('Kein Zug begonnen');
    for (const cell of cells) {
      if (!inside(cell, this.size)) continue;
      const index = indexOf(cell);
      const before = this.cells[index];
      if ((mode === 'draw') !== (before === null)) continue;
      const after = mode === 'erase' ? null : color;
      const known = this.stroke.get(index);
      this.stroke.set(index, { index, before: known ? known.before : before, after });
      this.cells[index] = after;
    }
  }

  /**
   * Verschiebt die ganze Figur um je eine Zelle pro Achse. Was an einer Seite des Rasters
   * hinausgeht, kommt gegenüber wieder herein. Ein Undo-Schritt.
   */
  shift(by: Readonly<Vec3>) {
    this.begin();
    const { count, layers } = this.size;
    const size = [count, count, layers];
    const old = this.snapshot();
    old.forEach((before, index) => {
      const cell = cellAt(index);
      if (!inside(cell, this.size)) return;
      const from = cell.map((v, a) => (v - by[a] + size[a]) % size[a]) as Vec3;
      const after = old[indexOf(from)];
      if (after === before) return;
      this.stroke!.set(index, { index, before, after });
      this.cells[index] = after;
    });
    this.commit();
  }

  commit() {
    const changes = [...(this.stroke?.values() ?? [])].filter((c) => c.before !== c.after);
    this.stroke = null;
    if (!changes.length) return;
    this.undoStack.push(changes);
    if (this.undoStack.length > HISTORY_LIMIT) this.undoStack.shift();
    this.redoStack = [];
  }

  get canUndo() { return this.undoStack.length > 0; }
  get canRedo() { return this.redoStack.length > 0; }

  undo() {
    this.commit();
    const changes = this.undoStack.pop();
    if (!changes) return;
    for (const c of changes) this.cells[c.index] = c.before;
    this.redoStack.push(changes);
  }

  redo() {
    this.commit();
    const changes = this.redoStack.pop();
    if (!changes) return;
    for (const c of changes) this.cells[c.index] = c.after;
    this.undoStack.push(changes);
  }

  /** Auch der Verlauf zählt, sonst könnte Undo eine gelöschte Farbe zurückholen. */
  usesColor(id: string): boolean {
    return this.cells.includes(id)
      || [...this.undoStack, ...this.redoStack].some((step) =>
        step.some((c) => c.before === id || c.after === id));
  }
}

export interface Ray {
  origin: Readonly<Vec3>;
  direction: Readonly<Vec3>;
}

export interface RayHit {
  cell: Vec3;
  /** Nach außen zeigende Normale der getroffenen Fläche. */
  normal: Vec3;
  distance: number;
}

/** Rechnet mm in Zellkoordinaten um. Die Streckenlänge t bleibt dabei in mm. */
function toCellSpace(ray: Ray, grid: Grid) {
  return {
    o: ray.origin.map((v, a) => (v - edgeAt(grid, a, 0)) / grid.cell) as Vec3,
    d: ray.direction.map((v) => v / grid.cell) as Vec3,
  };
}

/** Erster belegter Voxel entlang des Strahls, von außerhalb des Arbeitsraums gesehen. */
export function castRay(
  ray: Ray, cells: readonly Cell[], grid: Grid, layers = grid.layers,
): RayHit | null {
  const { o, d } = toCellSpace(ray, grid);
  const size = [grid.count, grid.count, layers];
  let enter = -Infinity;
  let exit = Infinity;
  let axis = -1;
  for (let a = 0; a < 3; a++) {
    if (d[a] === 0) {
      if (o[a] < 0 || o[a] >= size[a]) return null;
      continue;
    }
    const t0 = -o[a] / d[a];
    const t1 = (size[a] - o[a]) / d[a];
    if (Math.min(t0, t1) > enter) {
      enter = Math.min(t0, t1);
      axis = a;
    }
    exit = Math.min(exit, Math.max(t0, t1));
  }
  if (enter < 0 || enter >= exit) return null;

  const cell = o.map((v, a) =>
    Math.min(size[a] - 1, Math.max(0, Math.floor(v + d[a] * enter)))) as Vec3;
  cell[axis] = d[axis] > 0 ? 0 : size[axis] - 1;
  let distance = enter;
  for (;;) {
    if (cells[indexOf(cell)] !== null) {
      const normal: Vec3 = [0, 0, 0];
      normal[axis] = d[axis] > 0 ? -1 : 1;
      return { cell, normal, distance };
    }
    distance = Infinity;
    for (let a = 0; a < 3; a++) {
      if (d[a] === 0) continue;
      const t = (cell[a] + (d[a] > 0 ? 1 : 0) - o[a]) / d[a];
      if (t < distance) {
        distance = t;
        axis = a;
      }
    }
    cell[axis] += Math.sign(d[axis]);
    if (cell[axis] < 0 || cell[axis] >= size[axis]) return null;
  }
}

/** Ebene, in der ein Zeichenzug bleibt. */
export interface DrawPlane {
  axis: number;
  /** Lage der angeklickten Fläche in Zellkoordinaten. */
  position: number;
  /** Zellschicht, in die gezeichnet wird. */
  layer: number;
}

export function drawPlane(cell: Readonly<Vec3>, normal: Readonly<Vec3>): DrawPlane {
  const axis = normal.findIndex((v) => v !== 0);
  return {
    axis,
    position: cell[axis] + (normal[axis] > 0 ? 1 : 0),
    layer: cell[axis] + normal[axis],
  };
}

/** Oberseite des Sockels als Zeichenebene. */
export const BASE_PLANE: DrawPlane = { axis: 2, position: 0, layer: 0 };

export function cellOnPlane(ray: Ray, plane: DrawPlane, grid: Grid): Vec3 | null {
  const { o, d } = toCellSpace(ray, grid);
  if (d[plane.axis] === 0) return null;
  const t = (plane.position - o[plane.axis]) / d[plane.axis];
  if (t <= 0) return null;
  const cell = o.map((v, a) => Math.floor(v + d[a] * t)) as Vec3;
  cell[plane.axis] = plane.layer;
  return inside(cell, grid) ? cell : null;
}
