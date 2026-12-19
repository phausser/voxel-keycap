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
  voxels: [[[4, 4, 0], 'white'], [[9, 0, 15], 'black']],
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

test('Version 1 lädt mit konischem Sockel in normaler Höhe', () => {
  const project = loadWith((d) => {
    d.version = 1;
    delete d.base.form;
    delete d.base.height;
  })();
  expect(project).toEqual({ ...example(), baseShape: { form: 'tapered', height: 'normal' } });
});

describe('ungültige Dateien', () => {
  test.each(['', 'kein json', 'null', '[]', '{}', '{"format":"anderes"}'])('%j', (text) => {
    expect(() => parseProject(text)).toThrow(ProjectError);
  });

  test('neuere Version wird als solche benannt', () => {
    expect(loadWith((d) => { d.version = 3; })).toThrow(/neueren Version/);
  });

  test.each<[string, (d: any) => void]>([
    ['Version fehlt', (d) => { delete d.version; }],
    ['Name leer', (d) => { d.name = ' '; }],
    ['andere Voxelgröße', (d) => { d.voxelSize = 4; }],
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
  m.load(example().voxels);
  expect([...m.entries()]).toEqual(example().voxels);
  expect(m.canUndo).toBe(false);
  expect(m.usesColor('alt')).toBe(false);
});

test('Dateinamen sind überall zulässig', () => {
  expect(projectFileName('Hund')).toBe('Hund.keycap.json');
  expect(projectFileName('Bär: 1/2')).toBe('Bär- 1-2.keycap.json');
  expect(projectFileName('../..')).toBe('keycap.keycap.json');
});
