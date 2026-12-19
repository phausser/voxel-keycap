import type { TriMesh } from './geometry';

/** Binäres STL, 1 Einheit = 1 mm. */
export function toStl({ positions, indices }: TriMesh): ArrayBuffer {
  const count = indices.length / 3;
  const buffer = new ArrayBuffer(84 + count * 50);
  const view = new DataView(buffer);
  view.setUint32(80, count, true);

  let o = 84;
  const put = (v: number) => {
    view.setFloat32(o, v, true);
    o += 4;
  };
  for (let i = 0; i < indices.length; i += 3) {
    const [a, b, c] = [0, 1, 2].map((k) => {
      const p = indices[i + k] * 3;
      return [positions[p], positions[p + 1], positions[p + 2]];
    });
    const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    const len = Math.hypot(n[0], n[1], n[2]) || 1;
    n.forEach((x) => put(x / len));
    for (const p of [a, b, c]) p.forEach(put);
    o += 2;
  }
  return buffer;
}
