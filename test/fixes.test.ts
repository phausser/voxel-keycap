import { expect, test } from 'vitest';
import { planAssembly } from '../src/assembly';
import { jammedIssues, suggestFix } from '../src/fixes';
import { baseDims, DEFAULT_SHAPE } from '../src/params';
import { analyze } from '../src/parts';
import type { Vec3 } from '../src/voxels';

const dims = baseDims(DEFAULT_SHAPE, 6);
/** Weißer Würfel mit einzelnen andersfarbigen Voxeln. */
const block = (...spots: [Vec3, string][]): [Vec3, string][] => {
  const colors = new Map(spots.map(([c, color]) => [c.join(), color]));
  return Array.from({ length: 216 }, (_, i): [Vec3, string] => {
    const cell: Vec3 = [i % 6, Math.floor(i / 6) % 6, Math.floor(i / 36)];
    return [cell, colors.get(cell.join()) ?? 'white'];
  });
};
const jammedIn = (entries: [Vec3, string][]) =>
  planAssembly(analyze(entries, dims).parts, dims).jammed;

test('eingeschlossener Voxel: nur er ist markiert und bekommt die Farbe der Umgebung', () => {
  const figure = block([[3, 3, 3], 'black']);
  const jammed = jammedIn(figure);
  const issues = jammedIssues(jammed);
  expect(issues.map((i) => i.kind)).toEqual(['jammed', 'jammed']);
  expect(issues.flatMap((i) => i.cells)).toEqual([[3, 3, 3]]);
  expect(suggestFix(figure, dims, jammed)).toEqual({ cells: [[3, 3, 3]], color: 'white' });
});

test('mehrere eingeschlossene Voxel werden nacheinander gelöst', () => {
  const spots: [Vec3, string][] = [[[2, 2, 2], 'black'], [[4, 4, 4], 'red']];
  for (let left = 2; left > 0; left--) {
    const figure = block(...spots);
    const fix = suggestFix(figure, dims, jammedIn(figure))!;
    expect(fix.color).toBe('white');
    spots.splice(spots.findIndex(([c]) => c.join() === fix.cells[0].join()), 1);
  }
  expect(jammedIn(block(...spots))).toEqual([]);
});

test('kein Vorschlag, wenn nichts verhakt ist', () => {
  expect(suggestFix(block(), dims, jammedIn(block()))).toBeNull();
});
