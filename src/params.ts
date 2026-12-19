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

/** 12 mm = 6 Voxel à 2 mm oder 3 à 4 mm. Auf 18 mm liegen 8 Voxel à 2 mm mit 1 mm Rand. */
export const TOP_SIZES: Record<BaseForm, number> = { tapered: 12, straight: BASE.bottomSize };

/**
 * cavityHeight ist der Hohlraum von unten, darüber bleibt eine massive Decke für die
 * Stecklöcher. Die Löcher liegen teils über dem Kreuz (slotDepth).
 */
export const BASE_HEIGHTS = {
  normal: { height: 9.5, cavityHeight: 5.5, pegHoleDepth: 3, pegLength: 2.8 },
  low: { height: 6.5, cavityHeight: 4.2, pegHoleDepth: 1.5, pegLength: 1.3 },
} as const satisfies Record<BaseHeight, object>;

/** Von Form und Höhe abhängige Maße eines Sockels. */
export interface BaseDims {
  topSize: number;
  height: number;
  cavityHeight: number;
  pegHoleDepth: number;
  pegLength: number;
}

export const baseDims = ({ form, height }: BaseShape): BaseDims =>
  ({ topSize: TOP_SIZES[form], ...BASE_HEIGHTS[height] });

/**
 * Zapfen zwischen Teilen. Das Loch sitzt mittig in einem 4 × 4 × 4 mm großen Block;
 * mit Standardspiel bleiben ringsum 0,8 mm und am Boden 2 mm Material.
 */
export const JOINT = { holeDiameter: 2.1, holeDepth: 2, pegLength: 1.8 } as const;

export const VOXEL_SIZES = [2, 4] as const;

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
