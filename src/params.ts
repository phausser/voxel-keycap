/** Gemeinsame Maße aller Sockel in Millimetern. Was von Form und Höhe abhängt, liefert baseDims. */
export const BASE = {
  bottomSize: 18,
  bottomRadius: 1.5,
  wall: 1.5,

  postDiameter: 5.6,
  slotDepth: 4.2,
  /** Nennmaße des MX-Kreuzes, ohne Spiel. */
  crossLength: 4.0,
  crossThicknessHorizontal: 1.27,
  crossThicknessVertical: 1.17,
  /** Aufweitung am Druckbett gegen den "Elefantenfuß" der ersten Schichten. */
  leadIn: 0.2,
  leadInHeight: 0.4,

  pegHoleDiameter: 3,
  /** Löcher bei x = ±3, jeweils mittig in einem 2-mm-Voxel. */
  pegOffset: 3,
} as const;

export type BaseForm = 'tapered' | 'straight';
export type BaseHeight = 'normal' | 'low';
export interface BaseShape {
  form: BaseForm;
  height: BaseHeight;
}

export const DEFAULT_SHAPE: BaseShape = { form: 'tapered', height: 'normal' };

/** Kantenlänge der Oberseite. Auf sie verteilen sich die Voxel einer Reihe. */
export const TOP_SIZES: Record<BaseForm, number> = { tapered: 12, straight: BASE.bottomSize };

/**
 * cavityHeight ist der Hohlraum von unten, darüber bleibt eine massive Decke für die
 * Stecklöcher. Die Löcher liegen teils über dem Kreuz (slotDepth).
 */
export const BASE_HEIGHTS = {
  normal: { height: 9.5, cavityHeight: 5.5, pegHoleDepth: 3, pegLength: 2.8 },
  low: { height: 6.5, cavityHeight: 4.2, pegHoleDepth: 1.5, pegLength: 1.3 },
} as const satisfies Record<BaseHeight, object>;

/** Wählbare Anzahl Voxel pro Reihe, in Breite und Tiefe gleich. */
export const COUNTS = [5, 6, 7, 8, 9, 10, 11] as const;
export const DEFAULT_COUNT = 6;
/** Höchstens so hoch wird die Figur, in mm. */
export const FIGURE_HEIGHT = 32;

/** Von Form, Höhe und Voxelanzahl abhängige Maße. */
export interface BaseDims {
  topSize: number;
  height: number;
  cavityHeight: number;
  pegHoleDepth: number;
  pegLength: number;
  /** Voxel pro Reihe. */
  count: number;
  /** Kantenlänge eines Voxels in mm. */
  cell: number;
  /** Voxel übereinander. */
  layers: number;
}

export function baseDims({ form, height }: BaseShape, count: number): BaseDims {
  const topSize = TOP_SIZES[form];
  const cell = topSize / count;
  const layers = Math.floor(FIGURE_HEIGHT / cell + 1e-9);
  return { topSize, ...BASE_HEIGHTS[height], count, cell, layers };
}

/**
 * Zapfen zwischen Teilen. Mit Standardspiel bleiben um das Loch und an seinem Boden
 * mindestens wall mm Material.
 */
export const JOINT = { holeDiameter: 2.1, holeDepth: 2, pegLength: 1.8, wall: 0.8 } as const;

/**
 * Halbe Breite der Fuge, die Kanten ohne Dicke trennt. Viel schmaler als die Düse, im
 * Druck also nicht zu sehen.
 */
export const SEAM_GAP = 0.1;

export interface Fit {
  /** Spiel pro Seite am MX-Kreuz. */
  stem: number;
  /** Spiel pro Seite an den Steckzapfen. */
  peg: number;
}

export const DEFAULT_FIT: Fit = { stem: 0.08, peg: 0.15 };

/** Größtes einstellbares Spiel. */
export const FIT_MAX: Fit = { stem: 0.2, peg: 0.3 };

/** Spielwerte im Teststreifen, erkennbar an 1 bis 5 Kerben. */
export const STEM_TEST_VALUES = [0.04, 0.08, 0.12, 0.16, 0.2] as const;
