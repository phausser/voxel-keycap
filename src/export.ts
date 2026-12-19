import { strToU8, zipSync, type Zippable } from 'fflate';
import { printSide, type Step } from './assembly';
import type { TriMesh } from './geometry';
import { layDown } from './parts';
import type { BaseShape } from './params';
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

/** Von wo ein Teil eingesteckt wird, vom Betrachter vor der Taste aus gesehen. */
export function insertedFrom([x, y]: Step['out']): string {
  if (x) return x > 0 ? 'von rechts' : 'von links';
  if (y) return y > 0 ? 'von hinten' : 'von vorn';
  return 'von oben';
}

function holdText({ joint, pegs }: Step): string {
  if (joint === 'peg') return pegs.length === 1 ? '1 Zapfen' : `${pegs.length} Zapfen`;
  return joint === 'pocket' ? 'sitzt in einer Tasche, bei Bedarf kleben' : 'KLEBEN';
}

const SHAPE_TEXT = {
  tapered: 'konisch', straight: 'gerade', normal: 'normal hoch', low: 'flach',
} as const;

/** ZIP mit Sockel, einer STL pro Teil in Montagereihenfolge und Anleitung. */
export function buildArchive(
  name: string, base: { mesh: TriMesh; color: string; shape: BaseShape },
  steps: readonly Step[], meshes: readonly TriMesh[], palette: readonly PaletteColor[],
): Uint8Array<ArrayBuffer> {
  const colorName = (id: string) => palette.find((c) => c.id === id)!.name;
  const baseFile = `00_sockel_${slug(colorName(base.color))}.stl`;
  const files: Zippable = { [baseFile]: new Uint8Array(toStl(base.mesh)) };
  const lines = [
    `Montage: ${name}`, '',
    'Alles in 100 % und in der exportierten Lage drucken.',
    'Richtungen gelten von vorn gesehen.', '',
    `0. ${baseFile}: Sockel ${SHAPE_TEXT[base.shape.form]}, ${SHAPE_TEXT[base.shape.height]}, ${colorName(base.color)}`,
  ];
  steps.forEach((step, i) => {
    const color = colorName(step.part.color);
    const file = `${String(i + 1).padStart(2, '0')}_${slug(color)}.stl`;
    files[file] = new Uint8Array(toStl(layDown(meshes[i], printSide(step))));
    const loose = step.loose ? '; hält erst, wenn die folgenden Teile sitzen' : '';
    lines.push(`${i + 1}. ${file}: ${color}, ${insertedFrom(step.out)} einsetzen, ${holdText(step)}${loose}`);
  });
  files['montage.txt'] = strToU8(`${lines.join('\r\n')}\r\n`);
  return zipSync(files);
}
