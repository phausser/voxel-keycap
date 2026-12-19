import {
  baseDims, BASE_HEIGHTS, COUNTS, DEFAULT_COUNT, DEFAULT_FIT, DEFAULT_SHAPE, FIT_MAX, TOP_SIZES,
  type BaseShape, type Fit,
} from './params';
import { inside, refit, type Vec3 } from './voxels';

export interface PaletteColor {
  id: string;
  name: string;
  hex: string;
}

export interface Project {
  name: string;
  palette: PaletteColor[];
  baseColor: string;
  baseShape: BaseShape;
  /** Voxel pro Reihe. */
  count: number;
  fit: Fit;
  voxels: [Vec3, string][];
}

const FORMAT = 'voxel-keycap';
/** 2: Form und Höhe des Sockels. 3: Voxel pro Reihe statt fester Voxelgröße. */
const VERSION = 3;
/** Raster der Versionen 1 und 2: Voxel à 2 mm, breiter als der Sockel. */
const OLD_GRID = { count: 10, layers: 16 };
const BASE_TYPE = '1u-mx';

/** Fehler mit einer Meldung, die direkt angezeigt werden kann. */
export class ProjectError extends Error {}

export function newProject(): Project {
  return {
    name: 'Neue Figur',
    palette: [
      { id: 'white', name: 'Weiß', hex: '#f2f2ef' },
      { id: 'black', name: 'Schwarz', hex: '#2b2b2d' },
    ],
    baseColor: 'black',
    baseShape: { ...DEFAULT_SHAPE },
    count: DEFAULT_COUNT,
    fit: { ...DEFAULT_FIT },
    voxels: [],
  };
}

export function serializeProject(p: Project): string {
  return JSON.stringify({
    format: FORMAT,
    version: VERSION,
    name: p.name,
    count: p.count,
    base: { type: BASE_TYPE, ...p.baseShape, color: p.baseColor },
    fit: p.fit,
    palette: p.palette.map(({ id, name, hex }) => ({ id, name, hex })),
    voxels: p.voxels.map(([cell, color]) => [...cell, color]),
  });
}

type Json = Record<string, unknown>;

function check(ok: boolean, what: string): asserts ok {
  if (!ok) throw new ProjectError(`Die Datei ist beschädigt: ${what}.`);
}

const isObject = (v: unknown): v is Json =>
  typeof v === 'object' && v !== null && !Array.isArray(v);
const isText = (v: unknown): v is string => typeof v === 'string' && v.trim() !== '';

/**
 * Überträgt eine Figur aus dem alten 2-mm-Raster in das kleinste passende neue. Die Voxel
 * behalten ihre Anordnung, können aber etwas größer oder kleiner werden.
 */
function convertOld(voxels: [Vec3, string][], shape: BaseShape) {
  for (const count of shape.form === 'tapered' ? [6, 8, 10] : [8, 10]) {
    const moved = refit(voxels, OLD_GRID, baseDims(shape, count));
    if (moved) return { count, voxels: moved };
  }
  // Mit 10 pro Reihe ist das neue Raster nie kleiner als das alte.
  throw new Error('Altes Raster passt nicht');
}

/** Liest und prüft eine Projektdatei vollständig. Wirft ProjectError, wenn etwas nicht stimmt. */
export function parseProject(text: string): Project {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new ProjectError('Die Datei ist kein gültiges Keycap-Projekt.');
  }
  if (!isObject(data) || data.format !== FORMAT) {
    throw new ProjectError('Die Datei ist kein Keycap-Projekt.');
  }
  const { version, name, voxelSize, count, base, fit, palette, voxels } = data;
  check(Number.isInteger(version) && (version as number) >= 1, 'Versionsnummer ungültig');
  if ((version as number) > VERSION) {
    throw new ProjectError('Die Datei stammt aus einer neueren Version des Editors.');
  }
  check(isText(name), 'Name fehlt');
  const old = (version as number) < 3;
  if (old) check(voxelSize === 2, 'Voxelgröße nicht unterstützt');
  else check(COUNTS.some((c) => c === count), 'Voxelanzahl nicht unterstützt');

  check(Array.isArray(palette) && palette.length > 0, 'Farbpalette fehlt');
  const ids = new Set<string>();
  const colors = palette.map((c: unknown): PaletteColor => {
    check(isObject(c) && isText(c.id) && isText(c.name), 'Farbe unvollständig');
    check(typeof c.hex === 'string' && /^#[0-9a-f]{6}$/i.test(c.hex), 'Farbwert ungültig');
    check(!ids.has(c.id), 'Farbe doppelt vorhanden');
    ids.add(c.id);
    return { id: c.id, name: c.name, hex: c.hex.toLowerCase() };
  });

  check(isObject(base) && base.type === BASE_TYPE, 'Sockel nicht unterstützt');
  check(typeof base.color === 'string' && ids.has(base.color), 'Sockelfarbe unbekannt');
  // Version 1 kannte nur den konischen Sockel in normaler Höhe.
  const { form, height } = version === 1 ? DEFAULT_SHAPE : base;
  check(typeof form === 'string' && Object.hasOwn(TOP_SIZES, form), 'Sockelform unbekannt');
  check(typeof height === 'string' && Object.hasOwn(BASE_HEIGHTS, height), 'Sockelhöhe unbekannt');

  check(isObject(fit), 'Passung fehlt');
  const fitValue = (key: keyof Fit): number => {
    const v = fit[key];
    check(typeof v === 'number' && v >= 0 && v <= FIT_MAX[key], 'Passung ungültig');
    return v;
  };

  check(Array.isArray(voxels), 'Voxel fehlen');
  const baseShape = { form, height } as BaseShape;
  const size = old ? OLD_GRID : baseDims(baseShape, count as number);
  const used = new Set<string>();
  const cells = voxels.map((v: unknown): [Vec3, string] => {
    check(Array.isArray(v) && v.length === 4, 'Voxel ungültig');
    const cell = v.slice(0, 3) as Vec3;
    const color: unknown = v[3];
    check(cell.every(Number.isInteger) && inside(cell, size), 'Voxel außerhalb des Arbeitsraums');
    check(typeof color === 'string' && ids.has(color), 'Voxelfarbe unbekannt');
    check(!used.has(cell.join()), 'Voxel doppelt vorhanden');
    used.add(cell.join());
    return [cell, color];
  });
  return {
    name,
    palette: colors,
    baseColor: base.color,
    baseShape,
    fit: { stem: fitValue('stem'), peg: fitValue('peg') },
    ...(old ? convertOld(cells, baseShape) : { count: count as number, voxels: cells }),
  };
}

/** Name ohne Zeichen, die auf macOS, Windows oder Linux Probleme machen. */
export function safeFileName(name: string): string {
  const safe = name.replace(/[\p{Cc}/\\:*?"<>|]+/gu, '-').replace(/^[\s.-]+|[\s.-]+$/g, '');
  return safe || 'keycap';
}

export const projectFileName = (name: string) => `${safeFileName(name)}.keycap.json`;
