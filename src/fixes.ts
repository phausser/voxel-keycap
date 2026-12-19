import { planAssembly } from './assembly';
import type { BaseDims } from './params';
import { add, analyze, NEIGHBORS, type Issue, type Part } from './parts';
import { cellAt, indexOf, inside, type Vec3 } from './voxels';

/** Vorschlag, der einen Fehler behebt: Diese Voxel erhalten die Farbe color. */
export interface Fix {
  cells: Vec3[];
  color: string;
}

/**
 * Verhakte Teile halten sich gegenseitig fest. Markiert werden alle außer dem größten,
 * sonst wäre meist die ganze Figur rot.
 */
export function jammedIssues(jammed: readonly Part[]): Issue[] {
  const largest = jammed.length > 1
    ? jammed.reduce((a, b) => (b.cells.length > a.cells.length ? b : a)) : null;
  return jammed.map((part) =>
    ({ kind: 'jammed', part, cells: part === largest ? [] : part.cells }));
}

/** Gibt einem kleinen verhakten Teil die Farbe eines Nachbarn, wenn das hilft. */
export function suggestFix(
  entries: Iterable<readonly [Vec3, string]>, base: BaseDims, jammed: readonly Part[],
): Fix | null {
  const colors = new Map([...entries].map(([cell, color]) => [indexOf(cell), color]));
  const smallest = [...jammed].sort((a, b) => a.cells.length - b.cells.length).slice(0, 5);
  for (const part of smallest) {
    const contact = new Map<string, number>();
    for (const cell of part.cells) {
      for (const n of NEIGHBORS) {
        const next = add(cell, n);
        const color = inside(next, base) ? colors.get(indexOf(next)) : undefined;
        if (color && color !== part.color) contact.set(color, (contact.get(color) ?? 0) + 1);
      }
    }
    for (const [color] of [...contact].sort((a, b) => b[1] - a[1])) {
      const changed = new Map(colors);
      for (const cell of part.cells) changed.set(indexOf(cell), color);
      const { parts, issues } = analyze(
        [...changed].map(([i, c]): [Vec3, string] => [cellAt(i), c]), base);
      if (!issues.length && planAssembly(parts, base).jammed.length < jammed.length) {
        return { cells: part.cells, color };
      }
    }
  }
  return null;
}
