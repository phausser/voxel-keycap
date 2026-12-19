/** Alle Maße in Millimetern. Ursprung: Mitte der Cap-Unterseite, Z nach oben. */
export const BASE = {
  bottomSize: 18,
  /** 12 mm = 6 Voxel à 2 mm oder 3 Voxel à 4 mm, beide Raster liegen bündig. */
  topSize: 12,
  bottomRadius: 1.5,
  height: 9.5,
  wall: 1.5,
  /** Hohlraum von unten. Darüber bleibt eine massive Decke für die Stecklöcher. */
  cavityHeight: 5.5,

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
  pegHoleDepth: 3,
  /** Löcher bei x = ±3, jeweils mittig in einem 2-mm-Voxel. */
  pegOffset: 3,
  pegLength: 2.8,
} as const;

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
