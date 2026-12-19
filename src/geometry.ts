import type { Manifold, ManifoldToplevel } from 'manifold-3d';
import { BASE, STEM_TEST_VALUES, VOXEL_SIZES, type Fit } from './params';

export interface TriMesh {
  positions: Float32Array;
  indices: Uint32Array;
}

const CIRCLE = 48;
/** Überstand beim Schneiden, damit keine deckungsgleichen Flächen entstehen. */
const EPS = 0.1;

type Track = <T extends { delete(): void }>(obj: T) => T;

/** Führt build aus und gibt danach alle WASM-Objekte wieder frei. */
function toMesh(build: (t: Track) => Manifold): TriMesh {
  const owned: { delete(): void }[] = [];
  try {
    const mesh = build((obj) => {
      owned.push(obj);
      return obj;
    }).getMesh();
    if (mesh.numProp !== 3) throw new Error('Unerwartetes Netzformat');
    return {
      positions: mesh.vertProperties.slice(),
      indices: mesh.triVerts.slice(),
    };
  } finally {
    for (const obj of owned) obj.delete();
  }
}

function taperedBlock(
  m: ManifoldToplevel, t: Track, bottom: number, top: number, radius: number, height: number,
): Manifold {
  const core = t(m.CrossSection.square(bottom - 2 * radius, true));
  const outline = t(core.offset(radius, 'Round', 2, CIRCLE));
  return t(outline.extrude(height, 0, 0, top / bottom));
}

function crossCutter(m: ManifoldToplevel, t: Track, clearance: number): Manifold {
  const bar = (x: number, y: number, depth: number) =>
    t(t(m.Manifold.cube([x, y, depth + EPS], true)).translate(0, 0, (depth - EPS) / 2));
  const cross = (extra: number, depth: number) => {
    const g = 2 * (clearance + extra);
    return [
      bar(BASE.crossLength + g, BASE.crossThicknessHorizontal + g, depth),
      bar(BASE.crossThicknessVertical + g, BASE.crossLength + g, depth),
    ];
  };
  return t(m.Manifold.union([
    ...cross(0, BASE.slotDepth),
    ...cross(BASE.leadIn, BASE.leadInHeight),
  ]));
}

export function buildBase(m: ManifoldToplevel, fit: Fit): TriMesh {
  return toMesh((t) => {
    const B = BASE;
    const outer = taperedBlock(m, t, B.bottomSize, B.topSize, B.bottomRadius, B.height);

    const sizeAt = (z: number) =>
      B.bottomSize + ((B.topSize - B.bottomSize) * z) / B.height;
    const cavity = t(taperedBlock(
      m, t,
      sizeAt(-EPS) - 2 * B.wall, sizeAt(B.cavityHeight) - 2 * B.wall,
      0.8, B.cavityHeight + EPS,
    ).translate(0, 0, -EPS));
    const post = t(m.Manifold.cylinder(
      B.cavityHeight + EPS, B.postDiameter / 2, B.postDiameter / 2, CIRCLE));

    const holes = [-1, 1].map((side) =>
      t(t(m.Manifold.cylinder(
        B.pegHoleDepth + EPS, B.pegHoleDiameter / 2, B.pegHoleDiameter / 2, CIRCLE,
      )).translate(side * B.pegOffset, 0, B.height - B.pegHoleDepth)));

    const shell = t(outer.subtract(cavity));
    const solid = t(shell.add(post));
    return t(m.Manifold.difference([solid, crossCutter(m, t, fit.stem), ...holes]));
  });
}

/** Fünf Kreuzaufnahmen mit steigendem Spiel an einer Leiste. */
export function buildStemTest(m: ManifoldToplevel): TriMesh {
  return toMesh((t) => {
    const pitch = 9;
    const barBottom = 5;
    const barHeight = 2.5;
    const r = BASE.postDiameter / 2;
    const n = STEM_TEST_VALUES.length;
    const solids = [
      t(t(m.Manifold.cube([(n - 1) * pitch + 2 * r, 2 * r, barHeight], true))
        .translate(0, 0, barBottom + barHeight / 2)),
    ];
    const cuts: Manifold[] = [];
    STEM_TEST_VALUES.forEach((clearance, i) => {
      const x = (i - (n - 1) / 2) * pitch;
      solids.push(t(t(m.Manifold.cylinder(barBottom + EPS, r, r, CIRCLE)).translate(x, 0, 0)));
      cuts.push(t(crossCutter(m, t, clearance).translate(x, 0, 0)));
      for (let k = 0; k <= i; k++) {
        cuts.push(t(t(m.Manifold.cube([0.6, 2 * r + 1, 1.6], true))
          .translate(x + (k - i / 2) * 1.2, 0, barBottom + barHeight)));
      }
    });
    return t(t(m.Manifold.union(solids)).subtract(t(m.Manifold.union(cuts))));
  });
}

/** Platte mit zwei Zapfen für die Stecklöcher. Liegt druckfertig mit den Zapfen nach oben. */
export function buildPegTest(m: ManifoldToplevel, fit: Fit): TriMesh {
  return toMesh((t) => {
    const thickness = VOXEL_SIZES[0];
    const r = BASE.pegHoleDiameter / 2 - fit.peg;
    const plate = t(t(m.Manifold.cube([BASE.topSize, BASE.topSize, thickness], true))
      .translate(0, 0, thickness / 2));
    const pegs = [-1, 1].map((side) =>
      t(t(m.Manifold.cylinder(BASE.pegLength + EPS, r, r, CIRCLE))
        .translate(side * BASE.pegOffset, 0, thickness - EPS)));
    return t(m.Manifold.union([plate, ...pegs]));
  });
}
