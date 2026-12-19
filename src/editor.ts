import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import type { TriMesh } from './geometry';
import type { BaseDims } from './params';
import {
  BASE_PLANE, blockCells, castRay, CELL, cellOnPlane, drawPlane, GRID, indexOf, mirrorCell, ORIGIN,
  type Cell, type DrawPlane, type Mode, type Ray, type Vec3, type VoxelModel,
} from './voxels';

export type Tool = Mode | 'pick';

export interface EditorSettings {
  tool: Tool;
  size: number;
  color: string;
  mirror: boolean;
  /** Anzahl sichtbarer Schichten. */
  layers: number;
}

/** Was in der Ansicht hervorgehoben wird. */
export interface Marks {
  /** Nur diese Voxel behalten ihre volle Farbe; null = alle. */
  focus: readonly Vec3[] | null;
  errors: readonly Vec3[];
}

/** Fertiges Teil in der Explosionsansicht. */
export interface ExplodedPart {
  mesh: TriMesh;
  color: string;
  /** Verschiebung in mm bei voll auseinandergezogener Figur. */
  offset: Readonly<Vec3>;
  cells: readonly Vec3[];
}

interface Callbacks {
  colorHex(id: string): string;
  baseColor(): string;
  onPick(id: string): void;
  onChange(): void;
}

interface Aim {
  cell: Vec3;
  plane: DrawPlane;
}

/** Würfelseite mit dunklerem Rand, damit einzelne Voxel erkennbar bleiben. */
function faceTexture(): THREE.Texture {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 64;
  const g = canvas.getContext('2d')!;
  g.fillStyle = '#b4b4b4';
  g.fillRect(0, 0, 64, 64);
  g.fillStyle = '#ffffff';
  g.fillRect(1.5, 1.5, 61, 61);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}

const BACKGROUND = '#6b6e73';

/** Kanten eines Basisvoxels als Linienpaare, relativ zu seiner Mitte. */
const CELL_EDGES = new THREE.EdgesGeometry(new THREE.BoxGeometry(CELL, CELL, CELL))
  .getAttribute('position');

export class Editor {
  private renderer = new THREE.WebGLRenderer({ antialias: true });
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(35, 1, 0.5, 500);
  private controls: OrbitControls;
  private raycaster = new THREE.Raycaster();
  private base = new THREE.Mesh(
    new THREE.BufferGeometry(),
    new THREE.MeshStandardMaterial({ roughness: 0.8, flatShading: true }),
  );
  private baseEdges = new THREE.LineSegments(
    new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: '#8d939b' }));
  /** Bereich, in dem Voxel voll aufliegen. Unsichtbar, nur zum Zielen. */
  private baseTop = new THREE.Mesh(new THREE.PlaneGeometry(), new THREE.MeshBasicMaterial());
  private grid: THREE.GridHelper | null = null;
  private voxels = new THREE.InstancedMesh(
    new THREE.BoxGeometry(CELL, CELL, CELL),
    new THREE.MeshStandardMaterial({ roughness: 0.8, map: faceTexture() }),
    GRID[0] * GRID[1] * GRID[2],
  );
  private previews = [0, 1].map(() => new THREE.Box3Helper(new THREE.Box3(), '#4da3ff'));
  private errorLines = new THREE.LineSegments(
    new THREE.BufferGeometry(),
    new THREE.LineBasicMaterial({ color: '#ff3b30', depthTest: false }),
  );
  private exploded: { source: ExplodedPart; mesh: THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial> }[] = [];
  private marks: Marks = { focus: null, errors: [] };
  private pointer: { x: number; y: number } | null = null;
  private stroke: { plane: DrawPlane; cells: readonly Cell[]; mode: Mode } | null = null;
  private frame = 0;

  constructor(
    viewport: HTMLElement,
    private model: VoxelModel,
    private settings: EditorSettings,
    private callbacks: Callbacks,
  ) {
    const canvas = this.renderer.domElement;
    this.renderer.setPixelRatio(window.devicePixelRatio);
    viewport.append(canvas);

    this.scene.background = new THREE.Color(BACKGROUND);
    this.scene.add(new THREE.HemisphereLight('#ffffff', '#777777', 2));
    for (const [x, y, z, power] of [[-20, -30, 50, 2], [15, -20, -40, 1]]) {
      const light = new THREE.DirectionalLight('#ffffff', power);
      light.position.set(x, y, z);
      this.scene.add(light);
    }

    this.baseTop.position.z = 0.01;
    this.baseTop.updateMatrixWorld();
    this.voxels.frustumCulled = false;
    this.scene.add(this.base, this.baseEdges, this.voxels, this.errorLines, ...this.previews);
    this.errorLines.renderOrder = 1;
    this.errorLines.frustumCulled = false;

    this.camera.up.set(0, 0, 1);
    this.camera.position.set(32, -62, 42.5);
    // Vor OrbitControls registriert (Capture am Elternelement), damit die Belegung
    // der linken Taste feststeht, bevor OrbitControls das Ereignis sieht.
    viewport.addEventListener('pointerdown', this.onDown, { capture: true });
    this.controls = new OrbitControls(this.camera, canvas);
    this.controls.target.set(0, 0, 4.5);
    this.controls.minDistance = 45;
    this.controls.maxDistance = 200;
    this.controls.mouseButtons = {
      LEFT: null, MIDDLE: THREE.MOUSE.PAN, RIGHT: THREE.MOUSE.ROTATE,
    };
    this.controls.update();
    this.controls.addEventListener('change', this.requestRender);

    canvas.addEventListener('pointermove', this.onMove);
    canvas.addEventListener('pointerup', this.onUp);
    canvas.addEventListener('pointercancel', this.onUp);
    canvas.addEventListener('pointerleave', () => {
      this.pointer = null;
      this.requestRender();
    });

    new ResizeObserver(() => {
      const { clientWidth: w, clientHeight: h } = viewport;
      if (!w || !h) return;
      this.renderer.setSize(w, h);
      this.camera.aspect = w / h;
      this.camera.updateProjectionMatrix();
      this.requestRender();
    }).observe(viewport);
  }

  get busy() { return this.stroke !== null; }

  setBase(mesh: TriMesh, { topSize, height }: BaseDims) {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(mesh.positions, 3));
    geometry.setIndex(new THREE.BufferAttribute(mesh.indices, 1));
    geometry.computeVertexNormals();
    this.base.geometry.dispose();
    this.base.geometry = geometry;
    this.baseEdges.geometry.dispose();
    this.baseEdges.geometry = new THREE.EdgesGeometry(geometry, 25);
    // Das Netz steht auf z = 0, in der Ansicht liegt dort die Oberseite.
    this.base.position.z = this.baseEdges.position.z = -height;
    this.base.updateMatrixWorld();

    const cells = 2 * Math.floor(topSize / 2 / CELL);
    this.baseTop.geometry.dispose();
    this.baseTop.geometry = new THREE.PlaneGeometry(cells * CELL, cells * CELL);
    if (this.grid) {
      this.scene.remove(this.grid);
      this.grid.dispose();
    }
    this.grid = new THREE.GridHelper(cells * CELL, cells, '#4da3ff', '#4da3ff');
    this.grid.rotation.x = Math.PI / 2;
    this.grid.position.z = 0.02;
    this.scene.add(this.grid);
    this.requestRender();
  }

  /** Setzt die Hervorhebungen. Sichtbar nach dem nächsten refresh. */
  setMarks(marks: Marks) {
    this.marks = marks;
  }

  /**
   * Zeigt statt der Voxel die fertigen Teile; eine leere Liste beendet die Ansicht.
   * Solange sie offen ist, lässt sich nichts bearbeiten.
   */
  setExploded(parts: readonly ExplodedPart[]) {
    for (const { mesh } of this.exploded) {
      this.scene.remove(mesh);
      mesh.geometry.dispose();
      mesh.material.dispose();
    }
    this.exploded = parts.map((source) => {
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.BufferAttribute(source.mesh.positions, 3));
      geometry.setIndex(new THREE.BufferAttribute(source.mesh.indices, 1));
      const mesh = new THREE.Mesh(
        geometry, new THREE.MeshStandardMaterial({ roughness: 0.8, flatShading: true }));
      this.scene.add(mesh);
      return { source, mesh };
    });
    this.voxels.visible = !parts.length;
    this.refresh();
  }

  /** 0 = zusammengesteckt, 1 = ganz auseinandergezogen. */
  setSpread(amount: number) {
    for (const { source, mesh } of this.exploded) {
      mesh.position.set(...(source.offset.map((v) => v * amount) as Vec3));
    }
    this.requestRender();
  }

  /** Überträgt Modell, Farben und Schichten in die Ansicht. */
  refresh() {
    const matrix = new THREE.Matrix4();
    const color = new THREE.Color();
    const background = new THREE.Color(BACKGROUND);
    const focus = this.marks.focus && new Set(this.marks.focus.map(indexOf));
    let n = 0;
    for (const [cell, id] of this.model.entries()) {
      if (cell[2] >= this.settings.layers) continue;
      matrix.setPosition(...(cell.map((v, a) => ORIGIN[a] + (v + 0.5) * CELL) as Vec3));
      this.voxels.setMatrixAt(n, matrix);
      color.set(this.callbacks.colorHex(id));
      if (focus && !focus.has(indexOf(cell))) color.lerp(background, 0.8);
      this.voxels.setColorAt(n, color);
      n++;
    }
    this.voxels.count = n;
    this.voxels.instanceMatrix.needsUpdate = true;
    if (this.voxels.instanceColor) this.voxels.instanceColor.needsUpdate = true;
    this.base.material.color.set(this.callbacks.colorHex(this.callbacks.baseColor()));
    if (focus) this.base.material.color.lerp(background, 0.8);
    for (const { source, mesh } of this.exploded) {
      mesh.material.color.set(this.callbacks.colorHex(source.color));
      if (focus && !focus.has(indexOf(source.cells[0]))) mesh.material.color.lerp(background, 0.8);
    }

    const lines: number[] = [];
    for (const cell of this.marks.errors) {
      if (cell[2] >= this.settings.layers) continue;
      for (let i = 0; i < CELL_EDGES.count; i++) {
        for (let a = 0; a < 3; a++) {
          lines.push(ORIGIN[a] + (cell[a] + 0.5) * CELL + CELL_EDGES.getComponent(i, a));
        }
      }
    }
    this.errorLines.geometry.dispose();
    this.errorLines.geometry = new THREE.BufferGeometry();
    this.errorLines.geometry.setAttribute('position', new THREE.Float32BufferAttribute(lines, 3));
    this.errorLines.visible = lines.length > 0;
    this.requestRender();
  }

  requestRender = () => {
    if (this.frame) return;
    this.frame = requestAnimationFrame(() => {
      this.frame = 0;
      this.updatePreview();
      this.renderer.render(this.scene, this.camera);
    });
  };

  private rayAt(x: number, y: number): Ray {
    const rect = this.renderer.domElement.getBoundingClientRect();
    this.camera.updateMatrixWorld();
    this.raycaster.setFromCamera(new THREE.Vector2(
      ((x - rect.left) / rect.width) * 2 - 1,
      1 - ((y - rect.top) / rect.height) * 2,
    ), this.camera);
    const { origin, direction } = this.raycaster.ray;
    return { origin: origin.toArray(), direction: direction.toArray() };
  }

  /** Was liegt unter dem Zeiger? Nutzt den zuletzt mit rayAt gesetzten Strahl. */
  private hit(ray: Ray, cells: readonly Cell[]) {
    const voxel = castRay(ray, cells, this.settings.layers);
    const top = this.raycaster.intersectObject(this.baseTop)[0];
    const body = this.raycaster.intersectObject(this.base)[0];
    const baseDistance = Math.min(top?.distance ?? Infinity, body?.distance ?? Infinity);
    if (voxel && voxel.distance < baseDistance) return { kind: 'voxel' as const, voxel };
    if (baseDistance === Infinity) return null;
    return { kind: 'base' as const, onTop: !!top && top.distance <= baseDistance };
  }

  private aim(x: number, y: number, mode: Mode, cells: readonly Cell[]): Aim | null {
    const ray = this.rayAt(x, y);
    if (this.stroke && mode === 'draw') {
      const cell = cellOnPlane(ray, this.stroke.plane);
      return cell && { cell, plane: this.stroke.plane };
    }
    const hit = this.hit(ray, cells);
    if (!hit) return null;
    if (hit.kind === 'voxel') {
      const plane = drawPlane(hit.voxel.cell, hit.voxel.normal);
      const cell = mode === 'draw' ? cellOnPlane(ray, plane) : hit.voxel.cell;
      return cell && { cell, plane };
    }
    if (mode !== 'draw' || !hit.onTop) return null;
    const cell = cellOnPlane(ray, BASE_PLANE);
    return cell && { cell, plane: BASE_PLANE };
  }

  /** Betroffene Blöcke; der zweite ist die Spiegelung. */
  private blocks(cell: Vec3): Vec3[][] {
    const block = blockCells(cell, this.settings.size, this.settings.layers);
    return this.settings.mirror ? [block, block.map(mirrorCell)] : [block];
  }

  private applyAt(x: number, y: number) {
    const stroke = this.stroke!;
    const aim = this.aim(x, y, stroke.mode, stroke.cells);
    if (aim) this.model.apply(stroke.mode, this.blocks(aim.cell).flat(), this.settings.color);
  }

  private onDown = (event: PointerEvent) => {
    if (event.button !== 0 || this.stroke) return;
    if (this.exploded.length) {
      this.controls.mouseButtons.LEFT = THREE.MOUSE.ROTATE;
      return;
    }
    const { clientX: x, clientY: y } = event;
    const cells = this.model.snapshot();
    const hit = this.hit(this.rayAt(x, y), cells);
    this.controls.mouseButtons.LEFT = hit ? null : THREE.MOUSE.ROTATE;
    if (!hit) return;

    const { tool } = this.settings;
    if (tool === 'pick') {
      this.callbacks.onPick(hit.kind === 'voxel'
        ? this.model.get(hit.voxel.cell)! : this.callbacks.baseColor());
      return;
    }
    const aim = this.aim(x, y, tool, cells);
    if (!aim) return;
    this.renderer.domElement.setPointerCapture(event.pointerId);
    this.pointer = { x, y };
    this.model.begin();
    this.stroke = { plane: aim.plane, cells, mode: tool };
    this.applyAt(x, y);
    this.refresh();
  };

  private onMove = (event: PointerEvent) => {
    const from = this.pointer;
    const { clientX: x, clientY: y } = event;
    this.pointer = { x, y };
    if (this.stroke && from) {
      // Zwischenpunkte, damit schnelle Bewegungen keine Lücken lassen.
      const steps = Math.max(1, Math.ceil(Math.hypot(x - from.x, y - from.y) / 4));
      for (let i = 1; i <= steps; i++) {
        this.applyAt(from.x + ((x - from.x) * i) / steps, from.y + ((y - from.y) * i) / steps);
      }
      this.refresh();
    }
    this.requestRender();
  };

  private onUp = () => {
    if (!this.stroke) return;
    this.stroke = null;
    this.model.commit();
    this.callbacks.onChange();
    this.requestRender();
  };

  private updatePreview() {
    for (const p of this.previews) p.visible = false;
    const { tool } = this.settings;
    if (!this.pointer || tool === 'pick' || this.exploded.length) return;
    const cells = this.stroke?.cells ?? this.model.snapshot();
    const aim = this.aim(this.pointer.x, this.pointer.y, tool, cells);
    if (!aim) return;
    this.blocks(aim.cell).forEach((block, i) => {
      if (!block.length) return;
      const preview = this.previews[i];
      const corner = (c: Vec3, add: number) =>
        new THREE.Vector3(...(c.map((v, a) => ORIGIN[a] + (v + add) * CELL) as Vec3));
      preview.box.makeEmpty();
      for (const c of block) {
        preview.box.expandByPoint(corner(c, 0)).expandByPoint(corner(c, 1));
      }
      preview.box.expandByScalar(0.04);
      (preview.material as THREE.LineBasicMaterial).color.set(
        tool === 'erase' ? '#ff5a4d' : '#4da3ff');
      preview.visible = true;
    });
  }
}
