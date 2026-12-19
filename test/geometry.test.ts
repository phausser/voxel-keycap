import Module from 'manifold-3d';
import { expect, test } from 'vitest';
import { buildBase, buildPegTest, buildStemTest } from '../src/geometry';
import { BASE, DEFAULT_FIT } from '../src/params';
import { inspect } from './inspect';

const wasm = await Module();
wasm.setup();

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
