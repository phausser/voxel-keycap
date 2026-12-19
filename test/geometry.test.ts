import Module from 'manifold-3d';
import { describe, expect, test } from 'vitest';
import { buildBase, buildPegTest, buildStemTest } from '../src/geometry';
import {
  BASE, baseDims, DEFAULT_COUNT, DEFAULT_FIT, DEFAULT_SHAPE, FIT_MAX, type BaseShape,
} from '../src/params';
import { inspect } from './inspect';

const wasm = await Module();
wasm.setup();
const dims = baseDims(DEFAULT_SHAPE, DEFAULT_COUNT);
const SHAPES: BaseShape[] = [
  { form: 'tapered', height: 'normal' }, { form: 'tapered', height: 'low' },
  { form: 'straight', height: 'normal' }, { form: 'straight', height: 'low' },
];

test.each([
  ['Sockel', () => buildBase(wasm, DEFAULT_FIT, dims), [18, 18, 9.5]],
  ['Kreuz-Test', () => buildStemTest(wasm), [41.6, 5.6, 7.5]],
  ['Zapfen-Test', () => buildPegTest(wasm, DEFAULT_FIT, dims), [12, 12, 4.8]],
] as const)('%s: ein geschlossener Körper in Originalgröße', (_name, build, size) => {
  const r = inspect(build());
  expect(r.watertight).toBe(true);
  expect(r.shells).toBe(1);
  expect(r.volume).toBeGreaterThan(0);
  expect(r.minZ).toBeCloseTo(0, 4);
  r.size.forEach((v, k) => expect(v).toBeCloseTo(size[k], 3));
});

test('mehr Spiel am Kreuz entfernt Material', () => {
  const tight = inspect(buildBase(wasm, { ...DEFAULT_FIT, stem: 0 }, dims));
  const loose = inspect(buildBase(wasm, { ...DEFAULT_FIT, stem: 0.2 }, dims));
  expect(loose.volume).toBeLessThan(tight.volume);
  expect(loose.watertight).toBe(true);
});

describe.each(SHAPES)('Sockel $form, $height', (shape) => {
  const base = baseDims(shape, DEFAULT_COUNT);

  test('geschlossen und maßhaltig, auch mit größtem Spiel', () => {
    for (const fit of [DEFAULT_FIT, FIT_MAX]) {
      const r = inspect(buildBase(wasm, fit, base));
      expect(r.watertight).toBe(true);
      expect(r.shells).toBe(1);
      expect(r.size[0]).toBeCloseTo(18, 3);
      expect(r.size[2]).toBeCloseTo({ normal: 9.5, low: 6.5 }[shape.height], 3);
    }
  });

  test('mindestens 0,8 mm um und unter den Stecklöchern', () => {
    const floor = base.height - base.pegHoleDepth;
    expect(floor - base.cavityHeight).toBeGreaterThanOrEqual(0.8 - 1e-9);
    expect(floor - BASE.slotDepth).toBeGreaterThanOrEqual(0.8 - 1e-9);
    const edge = BASE.pegOffset + BASE.pegHoleDiameter / 2;
    expect(base.topSize / 2 - edge).toBeGreaterThanOrEqual(0.8);
    expect(base.pegLength).toBeLessThan(base.pegHoleDepth);
  });

  test('am fertigen Netz gemessen: Material unter den Löchern, Oberseite in voller Größe', () => {
    const mesh = buildBase(wasm, DEFAULT_FIT, base);
    const body = new wasm.Manifold(new wasm.Mesh({
      numProp: 3, vertProperties: mesh.positions, triVerts: mesh.indices,
    }));
    const bounds = body.slice(base.height - 1e-3).bounds();
    expect(bounds.max[0] - bounds.min[0]).toBeCloseTo(base.topSize, 2);
    const floor = wasm.Manifold.cylinder(0.79, 1.5, 1.5, 48)
      .translate(BASE.pegOffset, 0, base.height - base.pegHoleDepth - 0.795);
    expect(floor.subtract(body).volume()).toBeLessThan(1e-4);
  });
});
