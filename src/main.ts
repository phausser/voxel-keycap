import Module from 'manifold-3d';
import wasmUrl from 'manifold-3d/manifold.wasm?url';
import { planAssembly, type Assembly, type Step } from './assembly';
import { loadBackup, storeBackup } from './autosave';
import { Editor, type EditorSettings, type Tool } from './editor';
import { buildArchive } from './export';
import { jammedIssues, suggestFix, type Fix } from './fixes';
import { buildBase, buildParts, buildPegTest, buildStemTest, type TriMesh } from './geometry';
import { analyze, type Analysis, type Issue, type Part } from './parts';
import {
  baseDims, DEFAULT_COUNT, DEFAULT_SHAPE, FIT_MAX, type BaseForm, type BaseHeight, type BaseShape,
  type Fit,
} from './params';
import {
  newProject, parseProject, ProjectError, projectFileName, safeFileName, serializeProject,
  type Project,
} from './project';
import { toStl } from './stl';
import { refit, VoxelModel, type Vec3 } from './voxels';
import './style.css';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
/** Höchstens zwei Nachkommastellen, z. B. 2,57. */
const short = (v: number) => String(Number(v.toFixed(2))).replace('.', ',');
const mm = (v: number) => `${v.toFixed(2).replace('.', ',')} mm`;

function download(name: string, content: BlobPart, type: string) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

const ISSUE_TEXT: Record<Issue['kind'], string> = {
  floating: 'Schwebt: keine Verbindung zum Sockel.',
  jammed: 'Verhakt: Dieses Teil ist von anderen eingeschlossen oder hält sie fest und lässt sich nicht einsetzen.',
};

/** Weg pro Schritt in der Explosionsansicht bei 100 %, in mm. */
const EXPLODE_STEP = 8;

const TOOLS: Record<string, Tool> = { b: 'draw', c: 'paint', i: 'pick' };

async function start() {
  const wasm = await Module({ locateFile: () => wasmUrl });
  wasm.setup();

  /** Alles außer den Voxeln; die liegen im Modell. */
  let project: Omit<Project, 'voxels'> = newProject();
  /** Gibt es Änderungen, die noch in keiner Datei stehen? */
  let dirty = false;
  const model = new VoxelModel();
  const settings: EditorSettings = {
    tool: 'draw', color: project.palette[0].id, mirror: false,
    layers: baseDims(DEFAULT_SHAPE, DEFAULT_COUNT).layers,
  };

  const undo = $<HTMLButtonElement>('undo');
  const redo = $<HTMLButtonElement>('redo');
  const baseSelect = $<HTMLSelectElement>('base-color');
  const formSelect = $<HTMLSelectElement>('base-form');
  const heightSelect = $<HTMLSelectElement>('base-height');
  const dims = () => baseDims(project.baseShape, project.count);

  const nameInput = $<HTMLInputElement>('name');
  const fullProject = (): Project => ({ ...project, voxels: [...model.entries()] });

  const showMessage = (text: string) => {
    $('message').textContent = text;
    $('message').hidden = !text;
  };
  const showDirty = () => { $('dirty').hidden = !dirty; };

  let backupTimer = 0;
  const backup = () => {
    clearTimeout(backupTimer);
    backupTimer = 0;
    $('backup-warning').hidden = storeBackup({ project: fullProject(), dirty });
  };
  /** Nach jeder Änderung am Projekt aufrufen. */
  const changed = () => {
    dirty = true;
    showDirty();
    clearTimeout(backupTimer);
    backupTimer = window.setTimeout(backup, 300);
  };
  // Beim Schließen nicht auf den Timer warten.
  window.addEventListener('pagehide', () => { if (backupTimer) backup(); });

  let analysis: Analysis = { parts: [], issues: [] };
  let assembly: Assembly = { steps: [], jammed: [] };
  let selected: Part | null = null;
  let fix: Fix | null = null;

  /** Anzeigename; Teile gleicher Farbe werden durchgezählt. */
  const partName = (part: Part) => {
    const name = project.palette.find((c) => c.id === part.color)!.name;
    const same = analysis.parts.filter((p) => p.color === part.color);
    return same.length > 1 ? `${name} ${same.indexOf(part) + 1}` : name;
  };

  const showMarks = () => {
    editor.setMarks({
      focus: selected && selected.cells,
      errors: analysis.issues.flatMap((issue) => issue.cells),
      fix: fix?.cells ?? [],
    });
    editor.refresh();
  };

  const stepOf = (part: Part): Step | undefined => assembly.steps.find((s) => s.part === part);

  const renderParts = () => {
    $('parts').replaceChildren(...analysis.parts.map((part) => {
      const button = document.createElement('button');
      button.className = 'part';
      button.setAttribute('aria-pressed', String(part === selected));

      const swatch = document.createElement('span');
      swatch.className = 'swatch';
      swatch.style.background = project.palette.find((c) => c.id === part.color)!.hex;
      const name = document.createElement('span');
      name.textContent = partName(part);
      const size = document.createElement('small');
      size.textContent = `${part.size.map(short).join(' × ')} mm`;
      button.append(swatch, name, size);

      for (const issue of analysis.issues.filter((i) => i.part === part)) {
        const text = document.createElement('small');
        text.className = 'error';
        text.textContent = ISSUE_TEXT[issue.kind];
        button.append(text);
      }
      if (stepOf(part)?.joint === 'glue') {
        const text = document.createElement('small');
        text.className = 'warning';
        text.textContent = 'Muss geklebt werden: kein Platz für einen Zapfen.';
        button.append(text);
      }
      button.addEventListener('click', () => {
        selected = selected === part ? null : part;
        renderParts();
        showMarks();
      });
      return button;
    }));
    const bad = new Set(analysis.issues.map((i) => i.part)).size;
    $<HTMLButtonElement>('export-all').disabled = !analysis.parts.length || bad > 0;
    $('export-hint').textContent = !analysis.parts.length ? 'Noch keine Voxel gezeichnet.'
      : bad ? `Export gesperrt: ${bad} ${bad === 1 ? 'Teil hat' : 'Teile haben'} Fehler.`
        : 'Sockel, Teile in Montagereihenfolge und Anleitung (montage.txt).';
  };

  const explode = $<HTMLInputElement>('explode');
  /** Sind die Teile für die Explosionsansicht schon berechnet? */
  let exploded = false;
  const showExploded = () => {
    const amount = explode.valueAsNumber / 100;
    $('explode-value').textContent = amount ? `${explode.value} %` : 'aus';
    if ((amount > 0) !== exploded) {
      exploded = amount > 0;
      const meshes = exploded ? buildParts(wasm, assembly.steps, project.fit, dims()) : [];
      editor.setExploded(meshes.map((mesh, i) => {
        const { part, offset } = assembly.steps[i];
        return {
          mesh, color: part.color, cells: part.cells,
          offset: offset.map((v) => v * EXPLODE_STEP) as Vec3,
        };
      }));
    }
    editor.setSpread(amount);
  };
  const closeExploded = () => {
    explode.value = '0';
    showExploded();
  };
  explode.addEventListener('input', () => {
    showExploded();
  });

  const showFix = () => {
    $('fix').hidden = !fix;
    if (!fix) return;
    const { cells, color } = fix;
    const name = project.palette.find((c) => c.id === color)!.name;
    const what = cells.length === 1 ? 'den grün markierten Voxel' : `die ${cells.length} grün markierten Voxel`;
    const layer = Math.min(...cells.map((c) => c[2])) + 1;
    $('fix-text').textContent = `Vorschlag: ${what} in „${name}“ umfärben (Schicht ${layer} von unten).`;
  };
  $('fix-apply').addEventListener('click', () => {
    if (!fix) return;
    model.begin();
    model.apply('paint', fix.cells, fix.color);
    model.commit();
    voxelsChanged();
  });

  /** Nach jeder Änderung an den Voxeln aufrufen. */
  const updateParts = () => {
    analysis = analyze(model.entries(), dims());
    assembly = { steps: [], jammed: [] };
    if (!analysis.issues.length) {
      assembly = planAssembly(analysis.parts, dims());
      const { steps, jammed } = assembly;
      // Teileliste und Dateien laufen in Montagereihenfolge.
      analysis.parts = [...steps.map((s) => s.part), ...jammed];
      analysis.issues = jammedIssues(jammed);
    }
    fix = assembly.jammed.length ? suggestFix(model.entries(), dims(), assembly.jammed) : null;
    showFix();
    selected = null;
    closeExploded();
    explode.disabled = !analysis.parts.length || analysis.issues.length > 0;
    renderParts();
    showMarks();
  };

  const updateStatus = () => {
    undo.disabled = !model.canUndo;
    redo.disabled = !model.canRedo;
    const count = [...model.entries()].length;
    $('count').textContent = `${count} Voxel à ${short(dims().cell)} mm`;
    document.querySelectorAll<HTMLButtonElement>('[data-delete-color]').forEach((button) => {
      const id = button.dataset.deleteColor!;
      const used = project.palette.length === 1 || id === project.baseColor || model.usesColor(id);
      button.disabled = used;
      button.title = used
        ? 'Wird verwendet, auch in Schritten, die sich rückgängig machen lassen'
        : 'Farbe löschen';
    });
  };

  const editor = new Editor($('viewport'), model, settings, {
    colorHex: (id) => project.palette.find((c) => c.id === id)!.hex,
    baseColor: () => project.baseColor,
    onPick: (id) => {
      settings.color = id;
      renderPalette();
      setTool('draw');
    },
    onChange: () => {
      updateParts();
      updateStatus();
      changed();
    },
  });

  const setTool = (tool: Tool) => {
    settings.tool = tool;
    document.querySelectorAll<HTMLButtonElement>('[data-tool]').forEach((b) =>
      b.setAttribute('aria-pressed', String(b.dataset.tool === tool)));
    editor.requestRender();
  };
  const renderBaseOptions = () => {
    baseSelect.replaceChildren(...project.palette.map((c) => new Option(c.name, c.id)));
    baseSelect.value = project.baseColor;
  };

  const renderPalette = () => {
    $('palette').replaceChildren(...project.palette.map((color) => {
      const row = document.createElement('div');
      row.className = 'color';

      const radio = document.createElement('input');
      radio.type = 'radio';
      radio.name = 'color';
      radio.checked = color.id === settings.color;
      radio.ariaLabel = `${color.name} verwenden`;
      radio.addEventListener('change', () => {
        settings.color = color.id;
        radio.blur();
      });

      const hex = document.createElement('input');
      hex.type = 'color';
      hex.value = color.hex;
      hex.ariaLabel = `Farbton von ${color.name}`;
      hex.addEventListener('input', () => {
        color.hex = hex.value;
        renderParts();
        editor.refresh();
        changed();
      });

      const name = document.createElement('input');
      name.type = 'text';
      name.value = color.name;
      name.ariaLabel = 'Name der Farbe';
      name.addEventListener('change', () => {
        color.name = name.value.trim() || color.name;
        name.value = color.name;
        renderBaseOptions();
        renderParts();
        showFix();
        changed();
      });

      const remove = document.createElement('button');
      remove.textContent = '✕';
      remove.ariaLabel = `${color.name} löschen`;
      remove.dataset.deleteColor = color.id;
      remove.addEventListener('click', () => {
        project.palette.splice(project.palette.indexOf(color), 1);
        if (settings.color === color.id) settings.color = project.palette[0].id;
        renderPalette();
        changed();
      });

      row.append(radio, hex, name, remove);
      return row;
    }));
    renderBaseOptions();
    updateStatus();
  };

  const voxelsChanged = () => {
    updateParts();
    updateStatus();
    changed();
  };

  const step = (action: 'undo' | 'redo') => {
    if (!(action === 'undo' ? model.canUndo : model.canRedo)) return;
    model[action]();
    voxelsChanged();
  };

  document.querySelectorAll<HTMLButtonElement>('[data-shift]').forEach((b) =>
    b.addEventListener('click', () => {
      if (model.entries().next().done) return;
      model.shift(b.dataset.shift!.split(',').map(Number) as Vec3);
      voxelsChanged();
    }));

  document.querySelectorAll<HTMLButtonElement>('[data-tool]').forEach((b) =>
    b.addEventListener('click', () => setTool(b.dataset.tool as Tool)));
  document.querySelectorAll<HTMLButtonElement>('[data-count]').forEach((b) =>
    b.addEventListener('click', () => changeBase(project.baseShape, Number(b.dataset.count))));
  undo.addEventListener('click', () => step('undo'));
  redo.addEventListener('click', () => step('redo'));

  $('add-color').addEventListener('click', () => {
    const color = { id: crypto.randomUUID(), name: `Farbe ${project.palette.length + 1}`, hex: '#d9483b' };
    project.palette.push(color);
    settings.color = color.id;
    renderPalette();
    changed();
  });
  baseSelect.addEventListener('change', () => {
    project.baseColor = baseSelect.value;
    editor.refresh();
    updateStatus();
    changed();
  });

  $<HTMLInputElement>('mirror').addEventListener('change', (event) => {
    settings.mirror = (event.target as HTMLInputElement).checked;
    editor.requestRender();
  });
  const layers = $<HTMLInputElement>('layers');
  const showLayers = () => {
    $('layers-value').textContent =
      settings.layers === dims().layers ? 'alle' : `bis ${short(settings.layers * dims().cell)} mm`;
  };
  layers.addEventListener('input', () => {
    settings.layers = layers.valueAsNumber;
    showLayers();
    editor.refresh();
  });

  window.addEventListener('keydown', (event) => {
    if (dialog.open) return;
    const key = event.key.toLowerCase();
    if ((event.metaKey || event.ctrlKey) && (key === 's' || key === 'o')) {
      event.preventDefault();
      if (key === 's') save();
      else void open();
      return;
    }
    const target = event.target as HTMLElement;
    if (target.matches('input[type=text], select')) return;
    if (event.metaKey || event.ctrlKey) {
      if (key !== 'z') return;
      event.preventDefault();
      step(event.shiftKey ? 'redo' : 'undo');
      return;
    }
    if (event.altKey) return;
    if (TOOLS[key]) setTool(TOOLS[key]);
  });

  const updateBase = () => editor.setBase(buildBase(wasm, project.fit, dims()), dims());
  /** Zeigt Sockel und Raster des Projekts an. */
  const showBase = () => {
    formSelect.value = project.baseShape.form;
    heightSelect.value = project.baseShape.height;
    document.querySelectorAll<HTMLButtonElement>('[data-count]').forEach((b) =>
      b.setAttribute('aria-pressed', String(Number(b.dataset.count) === project.count)));
    $('cell-size').textContent = `Ein Voxel ist ${short(dims().cell)} mm groß.`;
    $('base-message').hidden = true;
    settings.layers = dims().layers;
    layers.max = String(settings.layers);
    layers.value = layers.max;
    showLayers();
    updateBase();
  };
  const changeBase = (shape: BaseShape, count: number) => {
    const [before, after] = [dims(), baseDims(shape, count)];
    if (before.count !== after.count || before.layers !== after.layers) {
      const voxels = [...model.entries()];
      const moved = voxels.length ? refit(voxels, before, after) : [];
      if (!moved) {
        showBase();
        $('base-message').textContent = `Die Figur passt nicht: Dort haben nur ${after.count} × ${after.count} Voxel Platz, ${after.layers} übereinander.`;
        $('base-message').hidden = false;
        return;
      }
      model.load(moved, after);
    }
    project.baseShape = shape;
    project.count = count;
    showBase();
    updateParts();
    updateStatus();
    changed();
  };
  const changeShape = () => changeBase(
    { form: formSelect.value as BaseForm, height: heightSelect.value as BaseHeight }, project.count);
  formSelect.addEventListener('change', changeShape);
  heightSelect.addEventListener('change', changeShape);
  const bindFit = (key: keyof Fit, onChange: () => void) => {
    const input = $<HTMLInputElement>(`fit-${key}`);
    const show = () => { $(`fit-${key}-value`).textContent = mm(project.fit[key]); };
    input.max = String(FIT_MAX[key]);
    input.addEventListener('input', () => {
      project.fit[key] = input.valueAsNumber;
      show();
      onChange();
      changed();
    });
    return () => {
      input.value = String(project.fit[key]);
      show();
    };
  };
  const showFit = [bindFit('stem', updateBase), bindFit('peg', closeExploded)];

  const exports: Record<string, () => TriMesh> = {
    'sockel': () => buildBase(wasm, project.fit, dims()),
    'test-kreuz': () => buildStemTest(wasm),
    'test-zapfen': () => buildPegTest(wasm, project.fit, dims()),
  };
  document.querySelectorAll<HTMLButtonElement>('[data-export]').forEach((button) =>
    button.addEventListener('click', () => {
      const name = button.dataset.export!;
      download(`${name}.stl`, toStl(exports[name]()), 'model/stl');
    }));

  $('export-all').addEventListener('click', () => {
    const base = {
      mesh: buildBase(wasm, project.fit, dims()),
      color: project.baseColor,
      shape: project.baseShape,
    };
    download(`${safeFileName(project.name)}.zip`,
      buildArchive(
        project.name, base, assembly.steps,
        buildParts(wasm, assembly.steps, project.fit, dims()), project.palette,
      ), 'application/zip');
  });

  const applyProject = ({ voxels, ...rest }: Project, isDirty: boolean) => {
    project = rest;
    model.load(voxels, dims());
    dirty = isDirty;
    nameInput.value = project.name;
    settings.color = project.palette[0].id;
    showFit.forEach((show) => show());
    showBase();
    renderPalette();
    showDirty();
    showMessage('');
    updateParts();
  };

  const dialog = $<HTMLDialogElement>('discard');
  /** Fragt nur nach, wenn sonst Änderungen verloren gingen. */
  const mayDiscard = () => new Promise<boolean>((resolve) => {
    if (!dirty) {
      resolve(true);
      return;
    }
    dialog.returnValue = '';
    dialog.addEventListener('close', () => resolve(dialog.returnValue === 'discard'), { once: true });
    dialog.showModal();
  });

  const save = () => {
    download(projectFileName(project.name), serializeProject(fullProject()), 'application/json');
    dirty = false;
    showDirty();
    showMessage('');
    backup();
  };

  const fileInput = $<HTMLInputElement>('file');
  const open = async () => {
    if (!(await mayDiscard())) return;
    // Leeren, damit sich dieselbe Datei erneut laden lässt.
    fileInput.value = '';
    fileInput.click();
  };
  fileInput.addEventListener('change', async () => {
    const file = fileInput.files?.[0];
    if (!file) return;
    try {
      applyProject(parseProject(await file.text()), false);
      backup();
    } catch (error) {
      if (!(error instanceof ProjectError)) console.error(error);
      showMessage(error instanceof ProjectError
        ? error.message : 'Die Datei konnte nicht gelesen werden.');
    }
  });

  $('save').addEventListener('click', save);
  $('open').addEventListener('click', () => void open());
  $('new').addEventListener('click', async () => {
    if (!(await mayDiscard())) return;
    applyProject(newProject(), false);
    backup();
  });
  nameInput.addEventListener('input', () => {
    project.name = nameInput.value.trim() || 'Neue Figur';
    changed();
  });
  nameInput.addEventListener('change', () => { nameInput.value = project.name; });

  setTool('draw');
  const stored = loadBackup();
  applyProject(stored?.project ?? newProject(), stored?.dirty ?? false);
}

start().catch((error) => {
  console.error(error);
  $('count').textContent = `Fehler beim Start: ${error.message ?? error}`;
});
