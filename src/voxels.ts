import { BASE } from './params';

export type Vec3 = [number, number, number];

/** Kantenlänge eines Basisvoxels in mm. */
export const CELL = 2;
/** Arbeitsraum in Basisvoxeln. */
export const GRID: Readonly<Vec3> = [10, 10, 16];
/** Lage der Ecke von Zelle 0,0,0 in mm. */
export const ORIGIN: Readonly<Vec3> = [
  (-GRID[0] * CELL) / 2, (-GRID[1] * CELL) / 2, BASE.height,
];
/** Abstand zweier Tastenmitten in mm. */
export const KEY_PITCH = 19.05;

export type Mode = 'draw' | 'erase' | 'paint';
/** Farb-ID oder null für leer. */
export type Cell = string | null;

const CELL_COUNT = GRID[0] * GRID[1] * GRID[2];
const HISTORY_LIMIT = 500;

export const indexOf = ([x, y, z]: Readonly<Vec3>) => x + GRID[0] * (y + GRID[1] * z);

export const cellAt = (i: number): Vec3 => [
  i % GRID[0],
  Math.floor(i / GRID[0]) % GRID[1],
  Math.floor(i / (GRID[0] * GRID[1])),
];

export const inGrid = (c: Readonly<Vec3>) => c.every((v, a) => v >= 0 && v < GRID[a]);

/**
 * Alle Zellen des Blocks, in dem cell liegt. Blöcke rasten am Arbeitsraum ein;
 * 4-mm-Blöcke liegen dadurch bündig zur 12-mm-Oberseite des Sockels.
 */
export function blockCells(cell: Readonly<Vec3>, sizeMm: number, layers = GRID[2]): Vec3[] {
  const n = sizeMm / CELL;
  const start = cell.map((v) => Math.floor(v / n) * n);
  const cells: Vec3[] = [];
  for (let z = 0; z < n; z++)
    for (let y = 0; y < n; y++)
      for (let x = 0; x < n; x++) {
        const c: Vec3 = [start[0] + x, start[1] + y, start[2] + z];
        if (inGrid(c) && c[2] < layers) cells.push(c);
      }
  return cells;
}

/** Spiegelt links/rechts. */
export const mirrorCell = ([x, y, z]: Readonly<Vec3>): Vec3 => [GRID[0] - 1 - x, y, z];

interface Change {
  index: number;
  before: Cell;
  after: Cell;
}

export class VoxelModel {
  private cells: Cell[] = Array.from({ length: CELL_COUNT }, () => null);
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
  load(entries: Iterable<readonly [Readonly<Vec3>, string]>) {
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
      if (!inGrid(cell)) continue;
      const index = indexOf(cell);
      const before = this.cells[index];
      if ((mode === 'draw') !== (before === null)) continue;
      const after = mode === 'erase' ? null : color;
      const known = this.stroke.get(index);
      this.stroke.set(index, { index, before: known ? known.before : before, after });
      this.cells[index] = after;
    }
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

  /** Ragt die Figur in den Bereich der Nachbartasten? */
  exceedsPitch(): boolean {
    for (const [cell] of this.entries()) {
      for (const a of [0, 1]) {
        const low = ORIGIN[a] + cell[a] * CELL;
        if (low < -KEY_PITCH / 2 || low + CELL > KEY_PITCH / 2) return true;
      }
    }
    return false;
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
function toCellSpace(ray: Ray) {
  return {
    o: ray.origin.map((v, a) => (v - ORIGIN[a]) / CELL) as Vec3,
    d: ray.direction.map((v) => v / CELL) as Vec3,
  };
}

/** Erster belegter Voxel entlang des Strahls, von außerhalb des Arbeitsraums gesehen. */
export function castRay(ray: Ray, cells: readonly Cell[], layers = GRID[2]): RayHit | null {
  const { o, d } = toCellSpace(ray);
  const size = [GRID[0], GRID[1], layers];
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

export function cellOnPlane(ray: Ray, plane: DrawPlane): Vec3 | null {
  const { o, d } = toCellSpace(ray);
  if (d[plane.axis] === 0) return null;
  const t = (plane.position - o[plane.axis]) / d[plane.axis];
  if (t <= 0) return null;
  const cell = o.map((v, a) => Math.floor(v + d[a] * t)) as Vec3;
  cell[plane.axis] = plane.layer;
  return inGrid(cell) ? cell : null;
}
