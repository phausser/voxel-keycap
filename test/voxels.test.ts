import { describe, expect, test } from 'vitest';
import { baseDims, COUNTS, DEFAULT_SHAPE } from '../src/params';
import {
  BASE_PLANE, castRay, cellAt, cellOnPlane, drawPlane, edgeAt, indexOf, MAX_GRID, mirrorCell,
  refit, VoxelModel, type Vec3,
} from '../src/voxels';

const grid = baseDims(DEFAULT_SHAPE, 6);
const center = (c: Vec3) => c.map((v, a) => edgeAt(grid, a, v + 0.5)) as Vec3;
const put = (m: VoxelModel, cells: Vec3[], color = 'white') => {
  m.begin();
  m.apply('draw', cells, color);
  m.commit();
};

describe('Raster', () => {
  test('Index und Zelle sind umkehrbar', () => {
    for (const c of [[0, 0, 0], [7, 0, 3], [4, 10, 28]] as Vec3[]) expect(cellAt(indexOf(c))).toEqual(c);
  });

  test.each(['tapered', 'straight'] as const)('%s: Reihe füllt genau die Oberseite', (form) => {
    for (const count of COUNTS) {
      const g = baseDims({ form, height: 'normal' }, count);
      const half = { tapered: 6, straight: 9 }[form];
      expect(edgeAt(g, 0, 0)).toBe(-half);
      expect(edgeAt(g, 1, count)).toBeCloseTo(half, 5);
      expect(g.layers * g.cell).toBeLessThanOrEqual(32 + 1e-9);
      expect((g.layers + 1) * g.cell).toBeGreaterThan(32);
      expect(g.layers).toBeLessThanOrEqual(MAX_GRID[2]);
    }
  });

  test('Spiegeln, auch mit Mittelreihe', () => {
    expect(mirrorCell([0, 1, 2], 6)).toEqual([5, 1, 2]);
    expect(mirrorCell([3, 1, 2], 7)).toEqual([3, 1, 2]);
  });

  test('Wechsel der Voxelanzahl hält die Figur mittig und ist umkehrbar', () => {
    const six = { count: 6, layers: 16 };
    const eight = { count: 8, layers: 21 };
    const figure: [Vec3, string][] = [[[0, 2, 0], 'a'], [[5, 3, 4], 'b']];
    const moved = refit(figure, six, eight)!;
    expect(moved).toEqual([[[1, 3, 0], 'a'], [[6, 4, 4], 'b']]);
    expect(refit(moved, eight, six)).toEqual(figure);
  });

  test('Wechsel rückt an den Rand oder lehnt ab, verliert aber nichts', () => {
    const eight = { count: 8, layers: 21 };
    const five = { count: 5, layers: 13 };
    expect(refit([[[7, 0, 0], 'a']], eight, five)).toEqual([[[4, 0, 0], 'a']]);
    expect(refit([[[0, 0, 0], 'a'], [[5, 0, 0], 'a']], eight, five)).toBeNull();
    expect(refit([[[0, 0, 13], 'a']], eight, five)).toBeNull();
    expect(refit([], eight, five)).toEqual([]);
  });
});

describe('Modell', () => {
  test('Zeichnen überschreibt nicht, Einfärben füllt nicht', () => {
    const m = new VoxelModel();
    put(m, [[1, 1, 0]]);
    put(m, [[1, 1, 0], [2, 1, 0]], 'black');
    expect(m.get([1, 1, 0])).toBe('white');
    expect(m.get([2, 1, 0])).toBe('black');
    m.begin();
    m.apply('paint', [[1, 1, 0], [5, 5, 5]], 'black');
    m.commit();
    expect(m.get([1, 1, 0])).toBe('black');
    expect(m.get([5, 5, 5])).toBeNull();
  });

  test('außerhalb des Arbeitsraums und im Sockel passiert nichts', () => {
    const m = new VoxelModel();
    m.load([], grid);
    put(m, [[4, 4, -1], [-1, 0, 0], [6, 0, 0], [0, 0, 16]]);
    expect([...m.entries()]).toHaveLength(0);
    expect(m.canUndo).toBe(false);
  });

  test('ein Zug ist ein Undo-Schritt', () => {
    const m = new VoxelModel();
    m.begin();
    m.apply('draw', [[1, 1, 0]], 'white');
    m.apply('draw', [[2, 1, 0]], 'white');
    m.commit();
    m.begin();
    m.apply('erase', [[1, 1, 0]], '');
    m.commit();
    m.undo();
    expect(m.get([1, 1, 0])).toBe('white');
    m.undo();
    expect([...m.entries()]).toHaveLength(0);
    m.redo();
    expect([...m.entries()]).toHaveLength(2);
    put(m, [[3, 3, 0]]);
    expect(m.canRedo).toBe(false);
  });

  test('Verschieben läuft an jeder Seite um und ist ein Undo-Schritt', () => {
    const m = new VoxelModel();
    m.load([[[0, 5, 0], 'a'], [[1, 5, 0], 'b'], [[3, 2, 15], 'a']], grid);
    const start = [...m.entries()];
    m.shift([-1, 0, 0]);
    expect([...m.entries()]).toEqual([[[0, 5, 0], 'b'], [[5, 5, 0], 'a'], [[2, 2, 15], 'a']]);
    m.undo();
    expect([...m.entries()]).toEqual(start);
    m.shift([0, 1, 0]);
    expect(m.get([0, 0, 0])).toBe('a');
    m.undo();
    m.shift([0, 0, 1]);
    expect(m.get([3, 2, 0])).toBe('a');
    m.undo();
    m.shift([0, 0, -1]);
    expect(m.get([0, 5, 15])).toBe('a');
    m.undo();
    for (const [by, n] of [[[1, 0, 0], 6], [[0, -1, 0], 6], [[0, 0, 1], 16]] as [Vec3, number][]) {
      for (let i = 0; i < n; i++) m.shift(by);
      expect([...m.entries()]).toEqual(start);
    }
  });

  test('leere Figur verschieben ist kein Undo-Schritt', () => {
    const m = new VoxelModel();
    m.shift([1, 0, 0]);
    expect(m.canUndo).toBe(false);
  });

  test('Farben im Verlauf gelten als verwendet', () => {
    const m = new VoxelModel();
    put(m, [[1, 1, 0]], 'red');
    m.undo();
    expect(m.usesColor('red')).toBe(true);
    expect(m.usesColor('blue')).toBe(false);
  });
});

describe('Strahl', () => {
  const m = new VoxelModel();
  put(m, [[4, 4, 0], [4, 4, 3]]);
  const cells = m.snapshot();
  const [x, y] = center([4, 4, 0]);
  const down = { origin: [x, y, 100] as Vec3, direction: [0, 0, -1] as Vec3 };

  test('trifft den obersten sichtbaren Voxel', () => {
    const hit = castRay(down, cells, grid)!;
    expect(hit.cell).toEqual([4, 4, 3]);
    expect(hit.normal).toEqual([0, 0, 1]);
    expect(hit.distance).toBeCloseTo(100 - 4 * grid.cell);
    expect(castRay(down, cells, grid, 2)!.cell).toEqual([4, 4, 0]);
  });

  test('schräg: die Fläche liegt auf dem Treffer', () => {
    const target = center([4, 4, 3]);
    const origin: Vec3 = [60, -50, 70];
    const d = target.map((v, a) => v - origin[a]);
    const len = Math.hypot(...d);
    const ray = { origin, direction: d.map((v) => v / len) as Vec3 };
    const hit = castRay(ray, cells, grid)!;
    expect(hit.cell).toEqual([4, 4, 3]);
    const axis = hit.normal.findIndex((v) => v !== 0);
    const p = origin[axis] + ray.direction[axis] * hit.distance;
    expect(p).toBeCloseTo(target[axis] + hit.normal[axis] * (grid.cell / 2));
    const next = cellOnPlane(ray, drawPlane(hit.cell, hit.normal), grid)!;
    expect(next.map((v, a) => v - hit.cell[a])).toEqual(hit.normal.map((v) => v));
  });

  test('daneben trifft nichts', () => {
    expect(castRay({ origin: [50, 0, 100], direction: [0, 0, -1] }, cells, grid)).toBeNull();
    expect(castRay({ origin: [x, y, 100], direction: [0, 0, 1] }, cells, grid)).toBeNull();
  });

  test('Sockeloberseite liefert Schicht 0', () => {
    expect(cellOnPlane(down, BASE_PLANE, grid)).toEqual([4, 4, 0]);
  });
});
