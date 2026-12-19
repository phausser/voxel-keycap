import Module from 'manifold-3d';
import wasmUrl from 'manifold-3d/manifold.wasm?url';
import { Editor, type EditorSettings, type Tool } from './editor';
import { buildBase, buildPegTest, buildStemTest, type TriMesh } from './geometry';
import { DEFAULT_FIT, VOXEL_SIZES, type Fit } from './params';
import { toStl } from './stl';
import { CELL, GRID, VoxelModel } from './voxels';
import './style.css';

interface PaletteColor {
  id: string;
  name: string;
  hex: string;
}

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const mm = (v: number) => `${v.toFixed(2).replace('.', ',')} mm`;

const TOOLS: Record<string, Tool> = { b: 'draw', e: 'erase', c: 'paint', i: 'pick' };

async function start() {
  const wasm = await Module({ locateFile: () => wasmUrl });
  wasm.setup();

  const palette: PaletteColor[] = [
    { id: 'white', name: 'Weiß', hex: '#f2f2ef' },
    { id: 'black', name: 'Schwarz', hex: '#2b2b2d' },
  ];
  let baseColor = 'black';
  const fit: Fit = { ...DEFAULT_FIT };
  const model = new VoxelModel();
  const settings: EditorSettings = {
    tool: 'draw', size: VOXEL_SIZES[0], color: 'white', mirror: false, layers: GRID[2],
  };

  const undo = $<HTMLButtonElement>('undo');
  const redo = $<HTMLButtonElement>('redo');
  const baseSelect = $<HTMLSelectElement>('base-color');

  const updateStatus = () => {
    undo.disabled = !model.canUndo;
    redo.disabled = !model.canRedo;
    $('warning').hidden = !model.exceedsPitch();
    const count = [...model.entries()].length;
    $('count').textContent = `${count} Voxel à ${CELL} mm`;
    document.querySelectorAll<HTMLButtonElement>('[data-delete-color]').forEach((button) => {
      const id = button.dataset.deleteColor!;
      const used = palette.length === 1 || id === baseColor || model.usesColor(id);
      button.disabled = used;
      button.title = used
        ? 'Wird verwendet, auch in Schritten, die sich rückgängig machen lassen'
        : 'Farbe löschen';
    });
  };

  const editor = new Editor($('viewport'), model, settings, {
    colorHex: (id) => palette.find((c) => c.id === id)!.hex,
    baseColor: () => baseColor,
    onPick: (id) => {
      settings.color = id;
      renderPalette();
      setTool('draw');
    },
    onChange: updateStatus,
  });

  const setTool = (tool: Tool) => {
    settings.tool = tool;
    document.querySelectorAll<HTMLButtonElement>('[data-tool]').forEach((b) =>
      b.setAttribute('aria-pressed', String(b.dataset.tool === tool)));
    editor.requestRender();
  };
  const setSize = (size: number) => {
    settings.size = size;
    document.querySelectorAll<HTMLButtonElement>('[data-size]').forEach((b) =>
      b.setAttribute('aria-pressed', String(Number(b.dataset.size) === size)));
    editor.requestRender();
  };

  const renderBaseOptions = () => {
    baseSelect.replaceChildren(...palette.map((c) => new Option(c.name, c.id)));
    baseSelect.value = baseColor;
  };

  const renderPalette = () => {
    $('palette').replaceChildren(...palette.map((color) => {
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
        editor.refresh();
      });

      const name = document.createElement('input');
      name.type = 'text';
      name.value = color.name;
      name.ariaLabel = 'Name der Farbe';
      name.addEventListener('change', () => {
        color.name = name.value.trim() || color.name;
        name.value = color.name;
        renderBaseOptions();
      });

      const remove = document.createElement('button');
      remove.textContent = '✕';
      remove.ariaLabel = `${color.name} löschen`;
      remove.dataset.deleteColor = color.id;
      remove.addEventListener('click', () => {
        palette.splice(palette.indexOf(color), 1);
        if (settings.color === color.id) settings.color = palette[0].id;
        renderPalette();
      });

      row.append(radio, hex, name, remove);
      return row;
    }));
    renderBaseOptions();
    updateStatus();
  };

  const step = (action: 'undo' | 'redo') => {
    if (editor.busy) return;
    model[action]();
    editor.refresh();
    updateStatus();
  };

  document.querySelectorAll<HTMLButtonElement>('[data-tool]').forEach((b) =>
    b.addEventListener('click', () => setTool(b.dataset.tool as Tool)));
  document.querySelectorAll<HTMLButtonElement>('[data-size]').forEach((b) =>
    b.addEventListener('click', () => setSize(Number(b.dataset.size))));
  undo.addEventListener('click', () => step('undo'));
  redo.addEventListener('click', () => step('redo'));

  $('add-color').addEventListener('click', () => {
    const color = { id: crypto.randomUUID(), name: `Farbe ${palette.length + 1}`, hex: '#d9483b' };
    palette.push(color);
    settings.color = color.id;
    renderPalette();
  });
  baseSelect.addEventListener('change', () => {
    baseColor = baseSelect.value;
    editor.refresh();
    updateStatus();
  });

  $<HTMLInputElement>('mirror').addEventListener('change', (event) => {
    settings.mirror = (event.target as HTMLInputElement).checked;
    editor.requestRender();
  });
  const layers = $<HTMLInputElement>('layers');
  const showLayers = () => {
    $('layers-value').textContent =
      settings.layers === GRID[2] ? 'alle' : `bis ${settings.layers * CELL} mm`;
  };
  layers.max = layers.value = String(GRID[2]);
  showLayers();
  layers.addEventListener('input', () => {
    settings.layers = layers.valueAsNumber;
    showLayers();
    editor.refresh();
  });

  window.addEventListener('keydown', (event) => {
    const target = event.target as HTMLElement;
    if (target.matches('input[type=text], select')) return;
    const key = event.key.toLowerCase();
    if (event.metaKey || event.ctrlKey) {
      if (key !== 'z') return;
      event.preventDefault();
      step(event.shiftKey ? 'redo' : 'undo');
      return;
    }
    if (event.altKey || editor.busy) return;
    if (TOOLS[key]) setTool(TOOLS[key]);
    const size = VOXEL_SIZES[Number(key) - 1];
    if (size) setSize(size);
  });

  const updateBase = () => editor.setBaseMesh(buildBase(wasm, fit));
  const bindFit = (key: keyof Fit, onChange: () => void) => {
    const input = $<HTMLInputElement>(`fit-${key}`);
    const show = () => { $(`fit-${key}-value`).textContent = mm(fit[key]); };
    input.value = String(fit[key]);
    show();
    input.addEventListener('input', () => {
      fit[key] = input.valueAsNumber;
      show();
      onChange();
    });
  };
  bindFit('stem', updateBase);
  bindFit('peg', () => {});

  const exports: Record<string, () => TriMesh> = {
    'sockel': () => buildBase(wasm, fit),
    'test-kreuz': () => buildStemTest(wasm),
    'test-zapfen': () => buildPegTest(wasm, fit),
  };
  document.querySelectorAll<HTMLButtonElement>('[data-export]').forEach((button) =>
    button.addEventListener('click', () => {
      const name = button.dataset.export!;
      const url = URL.createObjectURL(new Blob([toStl(exports[name]())], { type: 'model/stl' }));
      const link = document.createElement('a');
      link.href = url;
      link.download = `${name}.stl`;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    }));

  updateBase();
  renderPalette();
  setTool('draw');
  setSize(VOXEL_SIZES[0]);
  editor.refresh();
}

start().catch((error) => {
  console.error(error);
  $('count').textContent = `Fehler beim Start: ${error.message ?? error}`;
});
