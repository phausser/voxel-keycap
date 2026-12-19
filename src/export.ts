import { zipSync, type Zippable } from 'fflate';
import type { TriMesh } from './geometry';
import { meshPart, type Part } from './parts';
import type { PaletteColor } from './project';
import { toStl } from './stl';

const UMLAUTS: Record<string, string> = { ä: 'ae', ö: 'oe', ü: 'ue', ß: 'ss' };

/** Kleinbuchstaben, Ziffern und Bindestriche, damit jeder Slicer den Namen verträgt. */
export function slug(text: string): string {
  return text.toLowerCase()
    .replace(/[äöüß]/g, (c) => UMLAUTS[c])
    .normalize('NFD').replace(/\p{M}/gu, '')
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'farbe';
}

/** ZIP mit einer STL pro Teil, Sockel zuerst. */
export function buildArchive(
  base: { mesh: TriMesh; color: string }, parts: readonly Part[], palette: readonly PaletteColor[],
): Uint8Array<ArrayBuffer> {
  const colorSlug = (id: string) => slug(palette.find((c) => c.id === id)!.name);
  const files: Zippable = {
    [`00_sockel_${colorSlug(base.color)}.stl`]: new Uint8Array(toStl(base.mesh)),
  };
  parts.forEach((part, i) => {
    const number = String(i + 1).padStart(2, '0');
    files[`${number}_${colorSlug(part.color)}.stl`] = new Uint8Array(toStl(meshPart(part)));
  });
  return zipSync(files);
}
