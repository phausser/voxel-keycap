import { expect } from 'vitest';
import type { TriMesh } from '../src/geometry';
import { toStl } from '../src/stl';

/** Liest das STL wie ein Slicer ein: nur lose Dreiecke, Ecken über Koordinaten verbunden. */
export function inspect(mesh: TriMesh) {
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
