import { strFromU8, unzipSync } from 'fflate';
import { describe, expect, test } from 'vitest';
import { buildArchive, slug } from '../src/export';
import { planAssembly } from '../src/assembly';
import { baseDims, DEFAULT_SHAPE } from '../src/params';
import { analyze as analyzeOn, layDown, meshPart } from '../src/parts';
import { newProject } from '../src/project';
import { CELL, type Vec3 } from '../src/voxels';
import { inspect } from './inspect';

const dims = baseDims(DEFAULT_SHAPE);
const analyze = (entries: [Vec3, string][], base = dims) => analyzeOn(entries, base);
const flat = (part: Parameters<typeof meshPart>[0]) => layDown(meshPart(part), [0, 0, -1]);

const white = (...cells: Vec3[]) => cells.map((c): [Vec3, string] => [c, 'white']);
const black = (...cells: Vec3[]) => cells.map((c): [Vec3, string] => [c, 'black']);
const kinds = (entries: [Vec3, string][]) => analyze(entries).issues.map((i) => i.kind);

describe('Teile', () => {
  test('gleiche Farbe mit gemeinsamer Fläche ist ein Teil', () => {
    const { parts, issues } = analyze(white([4, 4, 0], [5, 4, 0], [5, 4, 1]));
    expect(parts).toHaveLength(1);
    expect(parts[0].size).toEqual([4, 2, 4]);
    expect(issues).toEqual([]);
  });

  test('gleiche Farbe ohne Berührung sind zwei Teile', () => {
    expect(analyze(white([3, 4, 0], [6, 4, 0])).parts).toHaveLength(2);
  });

  test('andere Farbe trennt', () => {
    const { parts } = analyze([...white([3, 4, 0], [5, 4, 0]), ...black([4, 4, 0])]);
    expect(parts.map((p) => p.color).sort()).toEqual(['black', 'white', 'white']);
  });

  test('Reihenfolge beginnt am Sockel', () => {
    const { parts } = analyze([...black([4, 4, 1]), ...white([4, 4, 0])]);
    expect(parts.map((p) => p.color)).toEqual(['white', 'black']);
  });
});

describe('Fehler', () => {
  test('Diagonale Nachbarn gleicher Farbe sind getrennte Teile ohne Netzfehler', () => {
    const { parts, issues } = analyze(white([4, 4, 0], [5, 5, 0]));
    expect(parts).toHaveLength(2);
    expect(issues).toEqual([]);
  });

  test('Kantenberührung innerhalb eines Teils', () => {
    // Zwei diagonale Säulen, unten über Eck verbunden.
    const cells: Vec3[] = [[4, 4, 0], [5, 4, 0], [5, 5, 0], [4, 4, 1], [5, 5, 1]];
    const { issues } = analyze(white(...cells));
    expect(issues.map((i) => i.kind)).toEqual(['edge']);
    expect(issues[0].cells).toContainEqual([5, 5, 1]);
    expect(inspect(meshPart(issues[0].part)).watertight).toBe(false);
  });

  test('Eckberührung innerhalb eines Teils', () => {
    const path: Vec3[] = [
      [4, 4, 0], [3, 4, 0], [3, 4, 1], [3, 4, 2], [3, 5, 2], [4, 5, 2], [5, 5, 2], [5, 5, 1],
    ];
    expect(kinds(white(...path))).toEqual(['edge']);
  });

  test('schwebend, auch neben der Sockeloberseite', () => {
    expect(kinds(white([4, 4, 3]))).toEqual(['floating']);
    expect(kinds(white([1, 4, 0]))).toEqual(['floating']);
    expect(kinds(white([2, 2, 0], [7, 7, 0]))).toEqual([]);
  });

  test('gerader Sockel trägt 8 × 8 Voxel, der Rand zählt nicht als Auflage', () => {
    const straight = baseDims({ form: 'straight', height: 'low' });
    const issues = (...cells: Vec3[]) => analyze(white(...cells), straight).issues;
    expect(issues([1, 1, 0])).toEqual([]);
    expect(issues([8, 8, 0])).toEqual([]);
    expect(issues([0, 4, 0])).toHaveLength(1);
    expect(issues([9, 4, 0])).toHaveLength(1);
  });

  test('über ein anderes Teil verbunden schwebt nicht', () => {
    expect(kinds([...white([4, 4, 0]), ...black([4, 4, 1]), ...white([4, 4, 2])])).toEqual([]);
  });

  test('nur Kantenkontakt zum anderen Teil schwebt', () => {
    expect(kinds([...white([4, 4, 0]), ...black([5, 4, 1])])).toEqual(['floating']);
  });
});

describe('Netz', () => {
  test.each<[string, Vec3[], number]>([
    ['einzelner Voxel', [[4, 4, 0]], 1],
    ['L-Form', [[4, 4, 3], [5, 4, 3], [5, 4, 4]], 1],
    ['Ring', [[3, 3, 0], [4, 3, 0], [5, 3, 0], [3, 4, 0], [5, 4, 0], [3, 5, 0], [4, 5, 0], [5, 5, 0]], 1],
  ])('%s: geschlossen, maßhaltig, auf z = 0', (_name, cells, shells) => {
    const part = analyze(white(...cells)).parts[0];
    const r = inspect(flat(part));
    expect(r.watertight).toBe(true);
    expect(r.shells).toBe(shells);
    expect(r.volume).toBeCloseTo(cells.length * CELL ** 3, 3);
    expect(r.size).toEqual(part.size);
    expect(r.minZ).toBe(0);
  });

  test('fehlerfreie Zufallsfiguren ergeben geschlossene Netze, fehlerhafte nicht', () => {
    let seed = 1;
    const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
    const seen = { good: 0, bad: 0 };
    for (let run = 0; run < 300; run++) {
      const cells: Vec3[] = [];
      const density = 0.5 + random() * 0.5;
      for (let i = 0; i < 27; i++) {
        if (random() < density) cells.push([3 + (i % 3), 3 + (Math.floor(i / 3) % 3), Math.floor(i / 9)]);
      }
      const { parts, issues } = analyze(white(...cells));
      for (const part of parts) {
        const r = inspect(meshPart(part));
        expect(r.volume).toBeCloseTo(part.cells.length * CELL ** 3, 3);
        const bad = issues.some((i) => i.kind === 'edge' && i.part === part);
        expect(bad || r.watertight).toBe(true);
        seen[bad ? 'bad' : 'good']++;
      }
    }
    expect(seen.good).toBeGreaterThan(50);
    expect(seen.bad).toBeGreaterThan(50);
  });
});

test('ZIP enthält Sockel, eine STL pro Teil und die Anleitung', () => {
  const { parts } = analyze([...white([4, 4, 0]), ...black([4, 4, 1], [4, 4, 2])]);
  const base = { mesh: meshPart(parts[0]), color: 'black', shape: DEFAULT_SHAPE };
  const { steps } = planAssembly(parts, dims);
  const meshes = steps.map((s) => meshPart(s.part));
  const files = unzipSync(buildArchive('Hund', base, steps, meshes, newProject().palette));
  expect(Object.keys(files)).toEqual(
    ['00_sockel_schwarz.stl', '01_weiss.stl', '02_schwarz.stl', 'montage.txt']);
  expect(strFromU8(files['montage.txt'])).toContain('Sockel konisch, normal hoch, Schwarz');
  expect(strFromU8(files['montage.txt'])).toContain('2. 02_schwarz.stl: Schwarz, von oben einsetzen, KLEBEN');
  expect(files['01_weiss.stl'].byteLength).toBe(84 + 12 * 50);
});

test('Farbnamen werden dateitauglich', () => {
  expect(slug('Weiß')).toBe('weiss');
  expect(slug('Hell-Grün / Café')).toBe('hell-gruen-cafe');
  expect(slug('★')).toBe('farbe');
});
