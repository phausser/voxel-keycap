import Module from 'manifold-3d';
import { describe, expect, test } from 'vitest';
import { planAssembly, printSide } from '../src/assembly';
import { buildBase, buildParts, type TriMesh } from '../src/geometry';
import {
  baseDims, COUNTS, DEFAULT_COUNT, DEFAULT_FIT, DEFAULT_SHAPE, FIT_MAX, TOP_SIZES, type BaseDims,
} from '../src/params';
import { analyze, layDown } from '../src/parts';
import type { Vec3 } from '../src/voxels';
import { inspect } from './inspect';

const wasm = await Module();
wasm.setup();

const dims = baseDims(DEFAULT_SHAPE, DEFAULT_COUNT);

type Entries = [Vec3, string][];
/** Quader von min bis einschließlich max. */
const box = (color: string, min: Vec3, max: Vec3): Entries => {
  const out: Entries = [];
  for (let x = min[0]; x <= max[0]; x++)
    for (let y = min[1]; y <= max[1]; y++)
      for (let z = min[2]; z <= max[2]; z++) out.push([[x, y, z], color]);
  return out;
};
/** Spätere Einträge übermalen frühere. */
const figure = (...parts: Entries[]): Entries =>
  [...new Map(parts.flat().map((e) => [e[0].join(), e])).values()];
const planOn = (base: BaseDims, ...parts: Entries[]) => {
  const { parts: found, issues } = analyze(figure(...parts), base);
  expect(issues).toEqual([]);
  return planAssembly(found, base);
};
const plan = (...parts: Entries[]) => planOn(dims, ...parts);

const solid = (mesh: TriMesh) => new wasm.Manifold(new wasm.Mesh({
  numProp: 3, vertProperties: mesh.positions, triVerts: mesh.indices,
}));

/** Jedes Teil ist ein Körper und lässt sich ohne Überschneidung an seinen Platz schieben. */
function expectFits({ steps }: ReturnType<typeof planAssembly>, fit = DEFAULT_FIT, base = dims) {
  const meshes = buildParts(wasm, steps, fit, base);
  const placed = [solid(buildBase(wasm, fit, base)).translate(0, 0, -base.height)];
  steps.forEach((step, i) => {
    const r = inspect(layDown(meshes[i], printSide(step)));
    expect(r.watertight).toBe(true);
    expect(r.shells).toBe(1);
    expect(r.minZ).toBeCloseTo(0, 4);
    const body = solid(meshes[i]);
    for (const way of [0, 0.5, 1, 1.9, 3, 5, 9, 14, 22, 30]) {
      const moved = body.translate(step.out.map((v) => v * way) as Vec3);
      for (const other of placed) expect(moved.intersect(other).volume()).toBeLessThan(1e-3);
    }
    placed.push(body);
  });
  return meshes;
}

describe('Montage', () => {
  test('Stapel: Platte mit zwei Sockelzapfen, Block darauf mit zwei Zapfen', () => {
    const a = plan(box('white', [0, 0, 0], [5, 5, 1]), box('black', [0, 0, 2], [5, 5, 4]));
    expect(a.steps.map((s) => s.part.color)).toEqual(['white', 'black']);
    expect(a.steps.map((s) => s.out)).toEqual([[0, 0, 1], [0, 0, 1]]);
    expect(a.steps[0].pegs).toEqual([
      { center: [-3, 0, 0], host: null }, { center: [3, 0, 0], host: null },
    ]);
    expect(a.steps[1].pegs.map((p) => p.host)).toEqual([a.steps[0].part, a.steps[0].part]);
    expectFits(a);
  });

  test('Sockelzapfen nur bei voller Abdeckung', () => {
    expect(plan(box('white', [1, 2, 0], [1, 3, 1])).steps[0].joint).toBe('glue');
    expect(plan(box('white', [0, 2, 0], [2, 3, 1])).steps[0].pegs).toHaveLength(1);
  });

  test('4 × 4 mm Auflage ergibt genau einen Zapfen', () => {
    const a = plan(box('white', [0, 0, 0], [5, 5, 1]), box('black', [2, 2, 2], [3, 3, 3]));
    expect(a.steps[1].pegs).toEqual([{ center: [0, 0, 4], host: a.steps[0].part }]);
    expectFits(a);
  });

  test('zu dünnes Gegenstück: kein Zapfen, kleben', () => {
    const a = plan(box('white', [0, 0, 0], [5, 5, 0]), box('black', [2, 2, 1], [3, 3, 2]));
    expect(a.steps[1]).toMatchObject({ joint: 'glue', pegs: [] });
  });

  test('Auge in einer Tasche kommt von vorn und braucht keinen Kleber', () => {
    const a = plan(box('white', [0, 0, 0], [5, 5, 5]), box('black', [1, 0, 3], [1, 0, 3]));
    expect(a.steps[1]).toMatchObject({ out: [0, -1, 0], joint: 'pocket' });
    const [, eye] = expectFits(a);
    expect(inspect(eye).volume).toBeCloseTo((2 - 0.3) ** 2 * 2, 2);
  });

  test('Nase mit Zapfen von vorn', () => {
    const a = plan(box('white', [0, 1, 0], [5, 5, 5]), box('black', [2, 0, 2], [3, 0, 3]));
    expect(a.steps[1]).toMatchObject({ out: [0, -1, 0], joint: 'peg' });
    expectFits(a);
  });

  test('zwei Löcher im selben Teil kommen sich nicht in die Quere', () => {
    // Quer durch denselben 4-mm-Block: links und rechts je ein Ohr, oben ein Hut.
    const a = plan(
      box('white', [2, 2, 0], [3, 3, 3]), box('black', [0, 2, 2], [1, 3, 3]),
      box('red', [4, 2, 2], [5, 3, 3]), box('blue', [2, 2, 4], [3, 3, 5]));
    expect(a.steps).toHaveLength(4);
    expectFits(a);
  });

  test('von vier Seiten und oben umschlossen: Kern zuerst, dann Haube', () => {
    const a = plan(box('white', [0, 0, 0], [5, 5, 4]), box('black', [1, 1, 0], [4, 4, 2]));
    expect(a.steps.map((s) => s.part.color)).toEqual(['black', 'white']);
    expectFits(a);
  });

  test('verhakt: Ring um einen Hals zwischen zwei breiten Enden', () => {
    const a = plan(
      box('white', [0, 0, 0], [5, 5, 5]), box('black', [0, 0, 2], [5, 5, 3]),
      box('white', [2, 2, 2], [3, 3, 3]));
    expect(a.steps).toEqual([]);
    expect(a.jammed).toHaveLength(2);
  });

  test('mittleres Teil wird nicht unter dem oberen herausgezogen', () => {
    const a = plan(
      box('white', [2, 2, 0], [3, 3, 1]), box('black', [2, 2, 2], [3, 3, 3]),
      box('red', [2, 2, 4], [3, 3, 5]));
    expect(a.steps.map((s) => s.part.color)).toEqual(['white', 'black', 'red']);
    expect(a.steps.every((s) => !s.loose)).toBe(true);
    expect(a.steps.map((s) => s.offset)).toEqual([[0, 0, 1], [0, 0, 2], [0, 0, 3]]);
  });
});

test('dieselbe Figur passt mit denselben Zapfen auf alle vier Sockel', () => {
  for (const form of ['tapered', 'straight'] as const) {
    for (const height of ['normal', 'low'] as const) {
      const base = baseDims({ form, height }, 6);
      const a = planOn(base, box('white', [0, 1, 0], [5, 5, 1]), box('black', [1, 0, 0], [4, 0, 1]));
      expect(a.steps.map((s) => s.joint)).toContain('peg');
      expect(a.steps.flatMap((s) => s.pegs).filter((p) => !p.host)).toHaveLength(2);
      const meshes = expectFits(a, DEFAULT_FIT, base);
      const bottom = Math.min(...meshes.flatMap((m) => [...m.positions].filter((_, i) => i % 3 === 2)));
      expect(bottom).toBeCloseTo(-base.pegLength, 4);
    }
  }
});

test('Auge und diagonal liegender Fleck bleiben eigene Teile', () => {
  const a = plan(
    box('white', [0, 0, 0], [5, 5, 5]), box('black', [3, 0, 4], [3, 0, 4]),
    box('black', [4, 1, 4], [5, 2, 5]));
  expect(a.steps.map((s) => s.part.cells.length).sort((x, y) => y - x)).toEqual([207, 8, 1]);
  expect(a.steps.find((s) => s.part.cells.length === 1)).toMatchObject({
    out: [0, -1, 0], joint: 'pocket',
  });
  expectFits(a);
});

test('Spiel ändert keine Außenmaße freier Flächen', () => {
  const a = plan(box('white', [0, 0, 0], [5, 5, 1]), box('black', [0, 0, 2], [5, 5, 4]));
  const r = inspect(buildParts(wasm, a.steps, DEFAULT_FIT, dims)[0]);
  expect(r.size[0]).toBeCloseTo(12, 4);
  expect(r.size[2]).toBeCloseTo(4 + 2.8, 4);
});

test('Drucklage: Zapfen zeigen nicht nach unten, Pilz steht auf dem Hut', () => {
  const a = plan(box('white', [2, 2, 0], [3, 3, 1]), box('white', [0, 0, 2], [5, 5, 2]));
  expect(printSide(a.steps[0])).toEqual([0, 0, 1]);
  const b = plan(box('white', [0, 0, 0], [5, 5, 1]));
  expect(printSide(b.steps[0])).toEqual([0, 0, 1]);
});

test('Drehen spiegelt nicht', () => {
  const a = plan(box('white', [0, 2, 0], [2, 3, 1]));
  const [mesh] = buildParts(wasm, a.steps, DEFAULT_FIT, dims);
  const { volume } = inspect(mesh);
  for (const side of [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]] as Vec3[]) {
    expect(inspect(layDown(mesh, side)).volume).toBeCloseTo(volume, 2);
  }
});

describe.each(Object.keys(TOP_SIZES) as (keyof typeof TOP_SIZES)[])('Sockel %s', (form) => {
  test.each(COUNTS)('Zufallsfiguren mit %i Voxeln pro Reihe passen zusammen', (count) => {
    let seed = count;
    const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
    const pick = (n: number) => Math.floor(random() * n);
    const seen = { fits: 0, peg: 0, sideways: 0 };
    for (let run = 0; run < 120; run++) {
      const base = baseDims({ form, height: run % 4 < 2 ? 'normal' : 'low' }, count);
      const boxes = Array.from({ length: 6 }, (_, i) => {
        const min: Vec3 = [pick(count - 1), pick(count - 1), i ? pick(count - 1) : 0];
        // Mit der Anzahl wachsen die Quader, sonst wären sie für Zapfen zu klein.
        const max = min.map((v, a) =>
          Math.min(v + pick(Math.max(5, count - 2)), (a === 2 ? base.layers : count) - 1)) as Vec3;
        return box(['white', 'black', 'red'][pick(3)], min, max);
      });
      const { parts, issues } = analyze(figure(...boxes), base);
      if (issues.length) continue;
      const a = planAssembly(parts, base);
      if (a.jammed.length) continue;
      expect(a.steps).toHaveLength(parts.length);
      expectFits(a, run % 2 ? DEFAULT_FIT : FIT_MAX, base);
      seen.fits++;
      seen.peg += a.steps.filter((s) => s.pegs.some((p) => p.host)).length;
      seen.sideways += a.steps.filter((s) => s.out[2] === 0).length;
    }
    expect(seen.fits).toBeGreaterThan(5);
    expect(seen.peg).toBeGreaterThan(2);
    expect(seen.sideways).toBeGreaterThan(0);
  }, 60_000);

  test.each(COUNTS)('%i Voxel: Wand und Boden um jedes Loch mindestens 0,8 mm', (count) => {
    const base = baseDims({ form, height: 'normal' }, count);
    // Je so klein wie möglich: Das Gegenstück wächst, bis ein Zapfen passt.
    for (let size = 1; size <= count; size++) {
      for (let deep = 1; deep <= 3; deep++) {
        const a = planOn(
          base, box('white', [0, 0, 0], [size - 1, size - 1, deep - 1]),
          box('black', [0, 0, deep], [size - 1, size - 1, deep]));
        const pegs = a.steps[1].pegs;
        const fits = size * base.cell >= 2.1 + 2 * (0.8 + DEFAULT_FIT.peg) - 1e-9
          && deep * base.cell >= 2.8 - 1e-9;
        expect(pegs.length > 0).toBe(fits);
        for (const { center } of pegs) {
          for (const v of center.slice(0, 2)) {
            const low = v - 1.05 + base.topSize / 2;
            expect(low).toBeGreaterThanOrEqual(0.8 + DEFAULT_FIT.peg - 1e-5);
            expect(low + 2.1).toBeLessThanOrEqual(size * base.cell - 0.8 - DEFAULT_FIT.peg + 1e-5);
          }
        }
      }
    }
  });
});

test('viele Einzelteile bleiben schnell berechenbar', () => {
  const base = baseDims(DEFAULT_SHAPE, 11);
  const cells = box('white', [0, 0, 0], [10, 10, base.layers - 1])
    .map(([c]): [Vec3, string] => [c, (c[0] + c[1] + c[2]) % 2 ? 'white' : 'black']);
  const { parts } = analyze(cells, base);
  expect(parts).toHaveLength(11 * 11 * base.layers);
  const start = performance.now();
  expect(planAssembly(parts, base).jammed).toEqual([]);
  // Großzügig bemessen, CI-Rechner sind deutlich langsamer.
  expect(performance.now() - start).toBeLessThan(20_000);
}, 60_000);
