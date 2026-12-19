import { describe, expect, test } from 'vitest';
import { BASE } from '../src/params';
import {
  BASE_PLANE, blockCells, castRay, CELL, cellAt, cellOnPlane, drawPlane, GRID, indexOf,
  mirrorCell, ORIGIN, VoxelModel, type Vec3,
} from '../src/voxels';

const center = (c: Vec3) => c.map((v, a) => ORIGIN[a] + (v + 0.5) * CELL) as Vec3;
const put = (m: VoxelModel, cells: Vec3[], color = 'white') => {
  m.begin();
  m.apply('draw', cells, color);
  m.commit();
};

describe('Raster', () => {
  test('Index und Zelle sind umkehrbar', () => {
    for (const c of [[0, 0, 0], [9, 0, 3], [4, 7, 15]] as Vec3[]) expect(cellAt(indexOf(c))).toEqual(c);
  });

  test('4-mm-Blöcke liegen bündig zur Sockeloberseite', () => {
    const edge = (-BASE.topSize / 2 - ORIGIN[0]) / CELL;
    const xs = blockCells([edge, 4, 0], 4).map((c) => c[0]);
    expect(Math.min(...xs)).toBe(edge);
    expect(blockCells([3, 5, 1], 4)).toHaveLength(8);
    expect(blockCells([3, 5, 1], 2)).toEqual([[3, 5, 1]]);
  });

  test('ausgeblendete Schichten gehören nicht zum Block', () => {
    expect(blockCells([0, 0, 0], 4, 1)).toHaveLength(4);
  });

  test('Spiegeln erhält das 4-mm-Raster', () => {
    const sort = (cells: Vec3[]) => cells.map(indexOf).sort((a, b) => a - b);
    const block = blockCells([2, 4, 0], 4);
    expect(sort(block.map(mirrorCell))).toEqual(sort(blockCells(mirrorCell([2, 4, 0]), 4)));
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
    put(m, [[4, 4, -1], [-1, 0, 0], [GRID[0], 0, 0], [0, 0, GRID[2]]]);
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

  test('Farben im Verlauf gelten als verwendet', () => {
    const m = new VoxelModel();
    put(m, [[1, 1, 0]], 'red');
    m.undo();
    expect(m.usesColor('red')).toBe(true);
    expect(m.usesColor('blue')).toBe(false);
  });

  test('Warnung nur in der äußersten Reihe', () => {
    const m = new VoxelModel();
    put(m, [[1, 1, 0], [8, 8, 0]]);
    expect(m.exceedsPitch()).toBe(false);
    put(m, [[9, 5, 3]]);
    expect(m.exceedsPitch()).toBe(true);
  });
});

describe('Strahl', () => {
  const m = new VoxelModel();
  put(m, [[4, 4, 0], [4, 4, 3]]);
  const cells = m.snapshot();
  const [x, y] = center([4, 4, 0]);
  const down = { origin: [x, y, 100] as Vec3, direction: [0, 0, -1] as Vec3 };

  test('trifft den obersten sichtbaren Voxel', () => {
    const hit = castRay(down, cells)!;
    expect(hit.cell).toEqual([4, 4, 3]);
    expect(hit.normal).toEqual([0, 0, 1]);
    expect(hit.distance).toBeCloseTo(100 - (BASE.height + 4 * CELL));
    expect(castRay(down, cells, 2)!.cell).toEqual([4, 4, 0]);
  });

  test('schräg: die Fläche liegt auf dem Treffer', () => {
    const target = center([4, 4, 3]);
    const origin: Vec3 = [60, -50, 70];
    const d = target.map((v, a) => v - origin[a]);
    const len = Math.hypot(...d);
    const ray = { origin, direction: d.map((v) => v / len) as Vec3 };
    const hit = castRay(ray, cells)!;
    expect(hit.cell).toEqual([4, 4, 3]);
    const axis = hit.normal.findIndex((v) => v !== 0);
    const p = origin[axis] + ray.direction[axis] * hit.distance;
    expect(p).toBeCloseTo(target[axis] + hit.normal[axis] * (CELL / 2));
    const next = cellOnPlane(ray, drawPlane(hit.cell, hit.normal))!;
    expect(next.map((v, a) => v - hit.cell[a])).toEqual(hit.normal.map((v) => v));
  });

  test('daneben trifft nichts', () => {
    expect(castRay({ origin: [50, 0, 100], direction: [0, 0, -1] }, cells)).toBeNull();
    expect(castRay({ origin: [x, y, 100], direction: [0, 0, 1] }, cells)).toBeNull();
  });

  test('Sockeloberseite liefert Schicht 0', () => {
    expect(cellOnPlane(down, BASE_PLANE)).toEqual([4, 4, 0]);
  });
});
