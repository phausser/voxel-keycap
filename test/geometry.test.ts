import Module from 'manifold-3d';
import { expect, test } from 'vitest';
import { buildBase, buildPegTest, buildStemTest, type TriMesh } from '../src/geometry';
import { BASE, DEFAULT_FIT } from '../src/params';
import { toStl } from '../src/stl';

const wasm = await Module();
wasm.setup();

/** Liest das STL wie ein Slicer ein: nur lose Dreiecke, Ecken über Koordinaten verbunden. */
function inspect(mesh: TriMesh) {
  const stl = toStl(mesh);
  const view = new DataView(stl);
  const count = view.getUint32(80, true);
  expect(stl.byteLength).toBe(84 + count * 50);
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  const edges = new Map<string, number>();
  const parent = new Map<string, string>();
  const find = (k: string): string => {
    while (parent.get(k) !== k) k = parent.get(k)!;
    return k;
  };
  let volume = 0;
  for (let i = 0; i < count; i++) {
    const tri = [0, 1, 2].map((c) =>
      [0, 1, 2].map((a) => view.getFloat32(84 + i * 50 + 12 + c * 12 + a * 4, true)));
    const keys = tri.map((p) => p.join());
    const [a, b, c] = tri;
    volume += (a[0] * (b[1] * c[2] - b[2] * c[1]) - a[1] * (b[0] * c[2] - b[2] * c[0])
      + a[2] * (b[0] * c[1] - b[1] * c[0])) / 6;
    tri.forEach((p) => p.forEach((v, k) => {
      min[k] = Math.min(min[k], v);
      max[k] = Math.max(max[k], v);
    }));
    keys.forEach((k) => { if (!parent.has(k)) parent.set(k, k); });
    for (let k = 0; k < 3; k++) {
      const [p, q] = [keys[k], keys[(k + 1) % 3]];
      edges.set(`${p}|${q}`, (edges.get(`${p}|${q}`) ?? 0) + 1);
      parent.set(find(p), find(q));
    }
  }
  const watertight = [...edges].every(([k, n]) =>
    n === 1 && edges.get(k.split('|').reverse().join('|')) === 1);
  const shells = new Set([...parent.keys()].map(find)).size;
  return { size: max.map((v, k) => v - min[k]), minZ: min[2], volume, watertight, shells };
}

test.each([
  ['Sockel', () => buildBase(wasm, DEFAULT_FIT), [18, 18, 9.5]],
  ['Kreuz-Test', () => buildStemTest(wasm), [41.6, 5.6, 7.5]],
  ['Zapfen-Test', () => buildPegTest(wasm, DEFAULT_FIT), [12, 12, 4.8]],
] as const)('%s: ein geschlossener Körper in Originalgröße', (_name, build, size) => {
  const r = inspect(build());
  expect(r.watertight).toBe(true);
  expect(r.shells).toBe(1);
  expect(r.volume).toBeGreaterThan(0);
  expect(r.minZ).toBeCloseTo(0, 4);
  r.size.forEach((v, k) => expect(v).toBeCloseTo(size[k], 3));
});

test('mehr Spiel am Kreuz entfernt Material', () => {
  const tight = inspect(buildBase(wasm, { ...DEFAULT_FIT, stem: 0 }));
  const loose = inspect(buildBase(wasm, { ...DEFAULT_FIT, stem: 0.2 }));
  expect(loose.volume).toBeLessThan(tight.volume);
  expect(loose.watertight).toBe(true);
});

test('Stecklöcher brechen nicht in den Hohlraum durch', () => {
  expect(BASE.height - BASE.cavityHeight - BASE.pegHoleDepth).toBeGreaterThanOrEqual(1);
  expect(BASE.pegLength).toBeLessThan(BASE.pegHoleDepth);
});
