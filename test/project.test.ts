import { describe, expect, test } from 'vitest';
import {
  newProject, parseProject, ProjectError, projectFileName, serializeProject, type Project,
} from '../src/project';
import { VoxelModel } from '../src/voxels';

const example = (): Project => ({
  ...newProject(),
  name: 'Hund "Größe" 1',
  fit: { stem: 0.12, peg: 0.2 },
  baseShape: { form: 'straight', height: 'low' },
  count: 7,
  voxels: [[[4, 4, 0], 'white'], [[6, 0, 11], 'black']],
});

/** Ändert die gespeicherte Datei an einer Stelle und versucht sie zu laden. */
const loadWith = (change: (data: any) => void) => () => {
  const data = JSON.parse(serializeProject(example()));
  change(data);
  return parseProject(JSON.stringify(data));
};

test('Speichern und Laden ergibt dasselbe Projekt', () => {
  expect(parseProject(serializeProject(example()))).toEqual(example());
  expect(parseProject(serializeProject(newProject()))).toEqual(newProject());
});

describe('ältere Dateien mit 2-mm-Voxeln', () => {
  const load = (version: number, base: object, voxels: [number, number, number, string][]) => {
    const data = JSON.parse(serializeProject(newProject()));
    delete data.count;
    return parseProject(JSON.stringify({
      ...data, version, voxelSize: 2, voxels, base: { type: '1u-mx', color: 'black', ...base },
    }));
  };
  const straight = { form: 'straight', height: 'low' };

  test('Version 1: konisch und normal hoch, 6 pro Reihe', () => {
    expect(load(1, {}, [[2, 2, 0, 'white'], [7, 7, 15, 'black']])).toEqual({
      ...newProject(), count: 6, voxels: [[[0, 0, 0], 'white'], [[5, 5, 15], 'black']],
    });
  });

  test('breitere Figur bekommt 8 pro Reihe', () => {
    const p = load(1, {}, [[1, 4, 0, 'white'], [8, 4, 0, 'white']]);
    expect(p.count).toBe(8);
    expect(p.voxels.map(([c]) => c)).toEqual([[0, 3, 0], [7, 3, 0]]);
  });

  test('gerader Sockel der Version 2 bekommt 8 pro Reihe', () => {
    const p = load(2, straight, [[1, 1, 0, 'white']]);
    expect([p.count, p.baseShape, p.voxels]).toEqual([8, straight, [[[0, 0, 0], 'white']]]);
  });

  test('jede alte Figur passt, notfalls mit 10 pro Reihe', () => {
    const corners: [number, number, number, string][] = [[0, 0, 0, 'white'], [9, 9, 15, 'white']];
    for (const [version, base] of [[1, {}], [2, straight]] as const) {
      const p = load(version, base, corners);
      expect(p.count).toBe(10);
      expect(p.voxels.map(([c]) => c)).toEqual([[0, 0, 0], [9, 9, 15]]);
    }
    expect(load(2, straight, [[4, 4, 15, 'white']]).count).toBe(10);
  });
});

describe('ungültige Dateien', () => {
  test.each(['', 'kein json', 'null', '[]', '{}', '{"format":"anderes"}'])('%j', (text) => {
    expect(() => parseProject(text)).toThrow(ProjectError);
  });

  test('neuere Version wird als solche benannt', () => {
    expect(loadWith((d) => { d.version = 4; })).toThrow(/neueren Version/);
  });

  test.each<[string, (d: any) => void]>([
    ['Version fehlt', (d) => { delete d.version; }],
    ['Name leer', (d) => { d.name = ' '; }],
    ['Voxelanzahl unbekannt', (d) => { d.count = 12; }],
    ['Voxel über der Höhe', (d) => { d.voxels[0][2] = 12; }],
    ['Voxel neben dem Raster', (d) => { d.voxels[0][0] = 7; }],
    ['Palette leer', (d) => { d.palette = []; }],
    ['Farbe doppelt', (d) => { d.palette.push(d.palette[0]); }],
    ['Farbwert falsch', (d) => { d.palette[0].hex = 'red'; }],
    ['Sockelfarbe unbekannt', (d) => { d.base.color = 'x'; }],
    ['anderer Sockel', (d) => { d.base.type = '2u'; }],
    ['Sockelform fehlt', (d) => { delete d.base.form; }],
    ['Sockelform unbekannt', (d) => { d.base.form = 'toString'; }],
    ['Sockelhöhe unbekannt', (d) => { d.base.height = 'hoch'; }],
    ['Passung zu groß', (d) => { d.fit.stem = 5; }],
    ['Passung kein Wert', (d) => { d.fit.peg = null; }],
    ['Voxel außerhalb', (d) => { d.voxels[0][2] = -1; }],
    ['Voxel nicht ganzzahlig', (d) => { d.voxels[0][0] = 1.5; }],
    ['Voxel doppelt', (d) => { d.voxels.push(d.voxels[0]); }],
    ['Voxelfarbe unbekannt', (d) => { d.voxels[0][3] = 'x'; }],
    ['Voxel unvollständig', (d) => { d.voxels[0].pop(); }],
  ])('%s', (_name, change) => {
    expect(loadWith(change)).toThrow(ProjectError);
  });
});

test('Laden ersetzt die Figur und leert den Verlauf', () => {
  const m = new VoxelModel();
  m.begin();
  m.apply('draw', [[1, 1, 1]], 'alt');
  m.commit();
  m.load(example().voxels, { count: 7, layers: 12 });
  expect([...m.entries()]).toEqual(example().voxels);
  expect(m.canUndo).toBe(false);
  expect(m.usesColor('alt')).toBe(false);
});

test('Dateinamen sind überall zulässig', () => {
  expect(projectFileName('Hund')).toBe('Hund.keycap.json');
  expect(projectFileName('Bär: 1/2')).toBe('Bär- 1-2.keycap.json');
  expect(projectFileName('../..')).toBe('keycap.keycap.json');
});
