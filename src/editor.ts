import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import type { TriMesh } from './geometry';
import { baseDims, DEFAULT_COUNT, DEFAULT_SHAPE, type BaseDims } from './params';
import {
  BASE_PLANE, castRay, cellOnPlane, drawPlane, edgeAt, indexOf, MAX_GRID, mirrorCell,
  type Cell, type Mode, type Ray, type Vec3, type VoxelModel,
} from './voxels';

/** Gelöscht wird beim Zeichnen mit der rechten Maustaste. */
export type Tool = Exclude<Mode, 'erase'> | 'pick';

export interface EditorSettings {
  tool: Tool;
  color: string;
  mirror: boolean;
  /** Anzahl sichtbarer Schichten. */
  layers: number;
}

/** Was in der Ansicht hervorgehoben wird. */
export interface Marks {
  /** Nur diese Voxel behalten ihre volle Farbe; null = alle. */
  focus: readonly Vec3[] | null;
  /** Rot umrandete Voxel. */
  errors: readonly Vec3[];
  /** Grün: Voxel, deren Änderung den Fehler behebt. */
  fix: readonly Vec3[];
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

/** Ab dieser Bewegung in Pixeln ist ein Rechtsklick ein Drehen der Ansicht. */
const CLICK_TOLERANCE = 4;

const BACKGROUND = '#6b6e73';

/** Kanten eines Einheitswürfels als Linienpaare, relativ zu seiner Mitte. */
const CUBE_EDGES = new THREE.EdgesGeometry(new THREE.BoxGeometry())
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
  private dims = baseDims(DEFAULT_SHAPE, DEFAULT_COUNT);
  /** Oberseite des Sockels. Unsichtbar, nur zum Zielen. */
  private baseTop = new THREE.Mesh(new THREE.PlaneGeometry(), new THREE.MeshBasicMaterial());
  private grid: THREE.GridHelper | null = null;
  private voxels = new THREE.InstancedMesh(
    new THREE.BoxGeometry(),
    new THREE.MeshStandardMaterial({ roughness: 0.8, map: faceTexture() }),
    MAX_GRID[0] * MAX_GRID[1] * MAX_GRID[2],
  );
  private previews = [0, 1].map(() => new THREE.Box3Helper(new THREE.Box3(), '#4da3ff'));
  private errorLines = new THREE.LineSegments(
    new THREE.BufferGeometry(),
    new THREE.LineBasicMaterial({ color: '#ff3b30', depthTest: false }),
  );
  private exploded: { source: ExplodedPart; mesh: THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial> }[] = [];
  private marks: Marks = { focus: null, errors: [], fix: [] };
  private cube = new THREE.BoxGeometry();
  private fixMaterial = new THREE.MeshBasicMaterial({
    color: '#34c759', depthTest: false, transparent: true, opacity: 0.55,
  });
  private hints = new THREE.Group();
  private pointer: { x: number; y: number } | null = null;
  /** Gedrückte rechte Maustaste, solange sie noch als Klick zählt. */
  private erasing: { x: number; y: number; cell: Vec3 } | null = null;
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
    this.scene.add(this.base, this.baseEdges, this.voxels, this.errorLines, this.hints, ...this.previews);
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
    canvas.addEventListener('pointercancel', () => { this.erasing = null; });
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

  /** Setzt Sockel und Raster. Danach refresh aufrufen. */
  setBase(mesh: TriMesh, dims: BaseDims) {
    this.dims = dims;
    const { topSize, height, count } = dims;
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

    this.baseTop.geometry.dispose();
    this.baseTop.geometry = new THREE.PlaneGeometry(topSize, topSize);
    if (this.grid) {
      this.scene.remove(this.grid);
      this.grid.dispose();
    }
    this.grid = new THREE.GridHelper(topSize, count, '#4da3ff', '#4da3ff');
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
    const { cell: size } = this.dims;
    const matrix = new THREE.Matrix4().makeScale(size, size, size);
    const color = new THREE.Color();
    const background = new THREE.Color(BACKGROUND);
    const focus = this.marks.focus && new Set(this.marks.focus.map(indexOf));
    let n = 0;
    for (const [cell, id] of this.model.entries()) {
      if (cell[2] >= this.settings.layers) continue;
      matrix.setPosition(...(cell.map((v, a) => edgeAt(this.dims, a, v + 0.5)) as Vec3));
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
      for (let i = 0; i < CUBE_EDGES.count; i++) {
        for (let a = 0; a < 3; a++) {
          lines.push(edgeAt(this.dims, a, cell[a] + 0.5 + CUBE_EDGES.getComponent(i, a)));
        }
      }
    }
    this.errorLines.geometry.dispose();
    this.errorLines.geometry = new THREE.BufferGeometry();
    this.errorLines.geometry.setAttribute('position', new THREE.Float32BufferAttribute(lines, 3));
    this.errorLines.visible = lines.length > 0;
    this.showHints();
    this.requestRender();
  }

  /** Lösungsvorschlag, durch die Figur hindurch sichtbar. */
  private showHints() {
    this.hints.clear();
    for (const target of this.marks.fix) {
      if (target[2] >= this.settings.layers) continue;
      const mesh = new THREE.Mesh(this.cube, this.fixMaterial);
      mesh.position.set(...(target.map((v, a) => edgeAt(this.dims, a, v + 0.5)) as Vec3));
      mesh.scale.setScalar(this.dims.cell + 0.04);
      mesh.renderOrder = 2;
      this.hints.add(mesh);
    }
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
    const voxel = castRay(ray, cells, this.dims, this.settings.layers);
    const top = this.raycaster.intersectObject(this.baseTop)[0];
    const body = this.raycaster.intersectObject(this.base)[0];
    const baseDistance = Math.min(top?.distance ?? Infinity, body?.distance ?? Infinity);
    if (voxel && voxel.distance < baseDistance) return { kind: 'voxel' as const, voxel };
    if (baseDistance === Infinity) return null;
    return { kind: 'base' as const, onTop: !!top && top.distance <= baseDistance };
  }

  /** Zelle, auf die das Werkzeug an dieser Stelle wirkt. */
  private aim(x: number, y: number, mode: Mode): Vec3 | null {
    const ray = this.rayAt(x, y);
    const hit = this.hit(ray, this.model.snapshot());
    if (!hit) return null;
    if (hit.kind === 'voxel') {
      const { cell, normal } = hit.voxel;
      return mode === 'draw' ? cellOnPlane(ray, drawPlane(cell, normal), this.dims) : cell;
    }
    return mode === 'draw' && hit.onTop ? cellOnPlane(ray, BASE_PLANE, this.dims) : null;
  }

  /** Betroffene Zellen: die angeklickte und, wenn gewünscht, ihre Spiegelung. */
  private targets(cell: Vec3): Vec3[] {
    if (cell[2] >= this.settings.layers) return [];
    return this.settings.mirror ? [cell, mirrorCell(cell, this.dims.count)] : [cell];
  }

  /** Ein Klick ändert genau einen Voxel und ist ein Undo-Schritt. */
  private applyTo(cell: Vec3, mode: Mode) {
    this.model.begin();
    this.model.apply(mode, this.targets(cell), this.settings.color);
    this.model.commit();
    this.callbacks.onChange();
    this.requestRender();
  }

  private onDown = (event: PointerEvent) => {
    this.erasing = null;
    const { clientX: x, clientY: y } = event;
    const { tool } = this.settings;
    // Auf dem Mac gilt Ctrl+Klick als Rechtsklick.
    if (event.button === 2 || (event.button === 0 && event.ctrlKey)) {
      this.controls.mouseButtons.LEFT = null;
      if (tool !== 'draw' || this.exploded.length) return;
      const cell = this.aim(x, y, 'erase');
      if (cell) this.erasing = { x, y, cell };
      this.requestRender();
      return;
    }
    if (event.button !== 0) return;
    const hit = this.exploded.length ? null : this.hit(this.rayAt(x, y), this.model.snapshot());
    this.controls.mouseButtons.LEFT = hit ? null : THREE.MOUSE.ROTATE;
    if (!hit) return;
    if (tool === 'pick') {
      this.callbacks.onPick(hit.kind === 'voxel'
        ? this.model.get(hit.voxel.cell)! : this.callbacks.baseColor());
      return;
    }
    const cell = this.aim(x, y, tool);
    if (cell) this.applyTo(cell, tool);
  };

  private onMove = (event: PointerEvent) => {
    const { clientX: x, clientY: y } = event;
    this.pointer = { x, y };
    if (this.erasing && Math.hypot(x - this.erasing.x, y - this.erasing.y) > CLICK_TOLERANCE) {
      this.erasing = null;
    }
    this.requestRender();
  };

  private onUp = () => {
    const target = this.erasing;
    this.erasing = null;
    if (target) this.applyTo(target.cell, 'erase');
  };

  private updatePreview() {
    for (const p of this.previews) p.visible = false;
    const { tool } = this.settings;
    if (!this.pointer || tool === 'pick' || this.exploded.length) return;
    const { erasing } = this;
    const cell = erasing ? erasing.cell : this.aim(this.pointer.x, this.pointer.y, tool);
    if (!cell) return;
    this.targets(cell).forEach((target, i) => {
      const preview = this.previews[i];
      const corner = (step: number) =>
        new THREE.Vector3(...(target.map((v, a) => edgeAt(this.dims, a, v + step)) as Vec3));
      preview.box.set(corner(0), corner(1));
      preview.box.expandByScalar(0.04);
      (preview.material as THREE.LineBasicMaterial).color.set(
        erasing ? '#ff5a4d' : '#4da3ff');
      preview.visible = true;
    });
  }
}
