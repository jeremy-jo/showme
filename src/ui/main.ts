import {
  App,
  applyDocumentTheme,
  applyHostStyleVariables,
} from '@modelcontextprotocol/ext-apps';
import {
  ShowMeEngine,
  type PaperTheme,
  type ToolId,
} from './engine.js';
import { icons } from './icons.js';

declare global {
  interface Window {
    __SHOWME_MODE__?: 'standalone' | 'mcp';
    __SHOWME_INIT__?: {
      sketchId?: string;
      title?: string;
      note?: string;
      token?: string | null;
    };
  }
}

interface SketchMeta {
  id: string;
  title: string;
  note: string;
  width: number;
  height: number;
  updatedAt: string;
  pngPath: string;
  resourceUri: string;
}

interface OpenCanvasPayload {
  mode?: 'mcp' | 'standalone';
  sketchId?: string;
  title?: string;
  note?: string;
  hint?: string;
  backgroundDataUrl?: string;
  warning?: string;
}

const COLORS = [
  '#171717', // ink black
  '#e11d48', // redpen rose
  '#2563eb', // cobalt blue
  '#16a34a', // emerald
  '#f59e0b', // amber
  '#9333ea', // violet
  '#ffffff', // chalk white
  '#64748b', // slate
  '#0891b2', // cyan
  '#ea580c', // orange
  '#db2777', // magenta
  '#facc15', // highlighter yellow
];

const HIGHLIGHTER_DEFAULT = '#facc15';

// ---- DOM elements ----
const canvas = document.getElementById('sketch-canvas') as HTMLCanvasElement;
const stage = document.getElementById('canvas-stage') as HTMLDivElement;
const emptyHint = document.getElementById('empty-hint') as HTMLDivElement;
const dropOverlay = document.getElementById('drop-overlay') as HTMLDivElement;
const inlineText = document.getElementById('inline-text-input') as HTMLInputElement;
const imageInput = document.getElementById('image-file-input') as HTMLInputElement;
const noteInput = document.getElementById('note-input') as HTMLInputElement;
const statusEl = document.getElementById('status') as HTMLParagraphElement;
const activeColorDot = document.getElementById('active-color-dot') as HTMLSpanElement;
const strokeSlider = document.getElementById('stroke-size') as HTMLInputElement;
const strokeSizeVal = document.getElementById('stroke-size-val') as HTMLSpanElement;
const colorSwatchesEl = document.getElementById('color-swatches') as HTMLDivElement;
const btnUndo = document.getElementById('btn-undo') as HTMLButtonElement;
const btnRedo = document.getElementById('btn-redo') as HTMLButtonElement;
const btnImage = document.getElementById('btn-image') as HTMLButtonElement;
const btnCopy = document.getElementById('btn-copy') as HTMLButtonElement;
const btnAttach = document.getElementById('btn-attach') as HTMLButtonElement;
const attachLabel = document.getElementById('attach-label') as HTMLSpanElement;
const attachIcon = document.getElementById('attach-icon') as HTMLSpanElement;
const styleTrigger = document.getElementById('style-trigger') as HTMLButtonElement;
const moreTrigger = document.getElementById('more-trigger') as HTMLButtonElement;
const stylePopover = document.getElementById('style-popover') as HTMLDivElement;
const morePopover = document.getElementById('more-popover') as HTMLDivElement;
const historyPopover = document.getElementById('history-popover') as HTMLDivElement;
const historyList = document.getElementById('history-list') as HTMLDivElement;
const menuGrid = document.getElementById('menu-grid') as HTMLButtonElement;
const menuPenOnly = document.getElementById('menu-pen-only') as HTMLButtonElement;
const menuDownload = document.getElementById('menu-download') as HTMLButtonElement;
const menuHistory = document.getElementById('menu-history') as HTMLButtonElement;
const menuClearBg = document.getElementById('menu-clear-bg') as HTMLButtonElement;
const menuClear = document.getElementById('menu-clear') as HTMLButtonElement;
const penPill = document.getElementById('pen-pill') as HTMLDivElement;
const penOnlyQuick = document.getElementById('pen-only-quick') as HTMLButtonElement;
const toolbar = document.getElementById('main-toolbar') as HTMLDivElement;

// Inject inline SVG icons (zero external dependencies)
document.querySelectorAll<HTMLButtonElement>('[data-tool]').forEach((btn) => {
  const id = btn.dataset.tool as keyof typeof icons;
  btn.innerHTML = icons[id] ?? '';
});
btnUndo.innerHTML = icons.undo;
btnRedo.innerHTML = icons.redo;
btnImage.innerHTML = icons.image;
moreTrigger.innerHTML = icons.more;
btnCopy.innerHTML = icons.copy;
attachIcon.innerHTML = icons.send;
(document.getElementById('icon-grid') as HTMLSpanElement).innerHTML = icons.grid;
(document.getElementById('icon-stylus') as HTMLSpanElement).innerHTML = icons.stylus;
(document.getElementById('icon-download') as HTMLSpanElement).innerHTML = icons.download;
(document.getElementById('icon-history') as HTMLSpanElement).innerHTML = icons.history;
(document.getElementById('icon-clear-bg') as HTMLSpanElement).innerHTML = icons.image;
(document.getElementById('icon-trash') as HTMLSpanElement).innerHTML = icons.trash;

// ---- State ----
const isStandalone =
  window.__SHOWME_MODE__ === 'standalone' || window.parent === window;
const apiToken =
  window.__SHOWME_INIT__?.token ??
  new URLSearchParams(window.location.search).get('t');

function apiHeaders(extra: Record<string, string> = {}): Record<string, string> {
  return apiToken ? { ...extra, 'X-ShowMe-Token': apiToken } : { ...extra };
}

let mcpApp: App | null = null;
let currentSketchId: string | undefined = window.__SHOWME_INIT__?.sketchId;
let currentTitle = window.__SHOWME_INIT__?.title || 'Quick sketch';
let lastPenColor = '#e11d48';
let pendingTextPos: { x: number; y: number } | null = null;
let statusTimer: number | undefined;

function announce(msg: string, durationMs = 2600): void {
  statusEl.textContent = msg;
  statusEl.classList.add('visible');
  if (statusTimer) window.clearTimeout(statusTimer);
  statusTimer = window.setTimeout(() => {
    statusEl.classList.remove('visible');
  }, durationMs);
}

// ---- Engine ----
const engine = new ShowMeEngine(canvas, {
  onChange(state) {
    btnUndo.setAttribute('aria-disabled', String(!state.canUndo));
    btnRedo.setAttribute('aria-disabled', String(!state.canRedo));
    emptyHint.hidden = !state.isEmpty;
    menuClearBg.hidden = !state.hasBackground;
    penPill.hidden = !state.penDetected;
    penOnlyQuick.setAttribute('aria-pressed', String(state.penOnly));
    penOnlyQuick.textContent = state.penOnly ? 'Pen only: On' : 'Pen only: Off';
    menuPenOnly.setAttribute('aria-checked', String(state.penOnly));
  },
  onPenDetected() {
    announce('Stylus detected — toggle "Pen only" for palm rejection');
  },
  onRequestTextInput(clientX, clientY, boardX, boardY) {
    const stageRect = stage.getBoundingClientRect();
    pendingTextPos = { x: boardX, y: boardY };
    inlineText.value = '';
    inlineText.style.left = `${Math.max(8, Math.min(clientX - stageRect.left, stageRect.width - 150))}px`;
    inlineText.style.top = `${Math.max(8, Math.min(clientY - stageRect.top - 14, stageRect.height - 44))}px`;
    inlineText.hidden = false;
    // Focus synchronously inside the user gesture so Mobile Safari opens the keyboard.
    inlineText.focus({ preventScroll: true });
  },
});

function commitInlineText(): void {
  if (inlineText.hidden || !pendingTextPos) return;
  const val = inlineText.value.trim();
  const pos = pendingTextPos;
  inlineText.hidden = true;
  pendingTextPos = null;
  if (val) {
    engine.addText(pos.x, pos.y, val);
  }
}

inlineText.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') {
    e.preventDefault();
    commitInlineText();
  } else if (e.key === 'Escape') {
    inlineText.hidden = true;
    pendingTextPos = null;
  }
});
inlineText.addEventListener('blur', () => commitInlineText());

// ---- Tool controls ----
function selectTool(tool: ToolId): void {
  commitInlineText();
  engine.setTool(tool);
  document.querySelectorAll<HTMLButtonElement>('[data-tool]').forEach((btn) => {
    btn.setAttribute('aria-pressed', String(btn.dataset.tool === tool));
  });
  if (tool === 'highlighter') {
    engine.setColor(HIGHLIGHTER_DEFAULT);
    syncColorDot(HIGHLIGHTER_DEFAULT);
  } else if (tool === 'pen' && engine.getColor() === HIGHLIGHTER_DEFAULT) {
    engine.setColor(lastPenColor);
    syncColorDot(lastPenColor);
  }
}

document.querySelectorAll<HTMLButtonElement>('[data-tool]').forEach((btn) => {
  btn.addEventListener('click', () => {
    const tool = btn.dataset.tool as ToolId;
    selectTool(tool);
  });
});

function syncColorDot(color: string): void {
  activeColorDot.style.background = color;
  colorSwatchesEl.querySelectorAll<HTMLButtonElement>('.color-chip').forEach((chip) => {
    chip.setAttribute('aria-pressed', String(chip.dataset.color === color));
  });
}

// Populate color swatches
for (const hex of COLORS) {
  const chip = document.createElement('button');
  chip.type = 'button';
  chip.className = 'color-chip';
  chip.dataset.color = hex;
  chip.style.background = hex;
  chip.setAttribute('aria-label', `Color ${hex}`);
  chip.setAttribute('aria-pressed', String(hex === engine.getColor()));
  chip.addEventListener('click', () => {
    engine.setColor(hex);
    if (engine.getTool() !== 'highlighter') {
      lastPenColor = hex;
    }
    syncColorDot(hex);
  });
  colorSwatchesEl.appendChild(chip);
}
syncColorDot(engine.getColor());

strokeSlider.addEventListener('input', () => {
  const val = Number(strokeSlider.value);
  engine.setSize(val);
  strokeSizeVal.textContent = `${val} px`;
});

document.querySelectorAll<HTMLButtonElement>('[data-paper]').forEach((btn) => {
  btn.addEventListener('click', () => {
    const paper = btn.dataset.paper as PaperTheme;
    engine.setPaper(paper);
    stage.style.background =
      paper === 'dark' ? '#18181b' : paper === 'warm' ? '#faf7f2' : '#ffffff';
    document.querySelectorAll<HTMLButtonElement>('[data-paper]').forEach((b) => {
      b.setAttribute('aria-pressed', String(b === btn));
    });
  });
});

btnUndo.addEventListener('click', () => {
  if (btnUndo.getAttribute('aria-disabled') === 'true') return;
  engine.undo();
});

btnRedo.addEventListener('click', () => {
  if (btnRedo.getAttribute('aria-disabled') === 'true') return;
  engine.redo();
});

btnImage.addEventListener('click', () => imageInput.click());

imageInput.addEventListener('change', async () => {
  const file = imageInput.files?.[0];
  imageInput.value = '';
  if (!file) return;
  try {
    await engine.setBackgroundFromBlob(file);
    announce('Image loaded — draw right on top');
  } catch {
    announce('Could not load image');
  }
});

// Drag & drop screenshot onto canvas
let dragDepth = 0;
stage.addEventListener('dragenter', (e) => {
  if (!e.dataTransfer?.types.includes('Files')) return;
  e.preventDefault();
  dragDepth += 1;
  dropOverlay.hidden = false;
});
stage.addEventListener('dragover', (e) => {
  if (!e.dataTransfer?.types.includes('Files')) return;
  e.preventDefault();
});
stage.addEventListener('dragleave', () => {
  dragDepth = Math.max(0, dragDepth - 1);
  if (dragDepth === 0) dropOverlay.hidden = true;
});
stage.addEventListener('drop', async (e) => {
  e.preventDefault();
  dragDepth = 0;
  dropOverlay.hidden = true;
  const file = e.dataTransfer?.files?.[0];
  if (!file || !file.type.startsWith('image/')) {
    announce('Drop a PNG, JPEG, or WebP image');
    return;
  }
  try {
    await engine.setBackgroundFromBlob(file);
    announce('Screenshot added — annotate away');
  } catch {
    announce('Could not read dropped image');
  }
});

// Clipboard paste screenshot (Cmd/Ctrl+V)
window.addEventListener('paste', async (e) => {
  if (document.activeElement === noteInput || document.activeElement === inlineText) {
    return;
  }
  const items = e.clipboardData?.items;
  if (!items) return;
  for (const item of items) {
    if (item.type.startsWith('image/')) {
      const file = item.getAsFile();
      if (file) {
        e.preventDefault();
        try {
          await engine.setBackgroundFromBlob(file);
          announce('Pasted screenshot — draw right on top');
        } catch {
          announce('Could not paste image');
        }
        return;
      }
    }
  }
});

// Secondary menu actions
menuGrid.addEventListener('click', () => {
  const next = !engine.getShowGrid();
  engine.setShowGrid(next);
  menuGrid.setAttribute('aria-checked', String(next));
  announce(next ? 'Dot grid on' : 'Dot grid off');
});

function togglePenOnly(): void {
  const next = !engine.getPenOnly();
  engine.setPenOnly(next);
  announce(next ? 'Pen-only palm rejection on' : 'Pen & touch drawing enabled');
}

menuPenOnly.addEventListener('click', togglePenOnly);
penOnlyQuick.addEventListener('click', togglePenOnly);

menuDownload.addEventListener('click', async () => {
  morePopover.hidePopover?.();
  try {
    const blob = await engine.exportPngBlob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${currentTitle.toLowerCase().replace(/[^a-z0-9]+/g, '-') || 'sketch'}.png`;
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    announce('Downloaded PNG');
  } catch {
    announce('Download failed');
  }
});

menuClearBg.addEventListener('click', () => {
  morePopover.hidePopover?.();
  engine.clearBackground();
  announce('Background image removed');
});

menuClear.addEventListener('click', () => {
  morePopover.hidePopover?.();
  engine.clearAll();
  noteInput.value = '';
  currentSketchId = undefined;
  announce('Canvas cleared');
});

// Copy PNG to clipboard
async function copyPng(): Promise<void> {
  commitInlineText();
  try {
    const blob = await engine.exportPngBlob();
    if (typeof ClipboardItem !== 'undefined' && navigator.clipboard?.write) {
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
      announce('PNG copied to clipboard');
      return;
    }
    throw new Error('Clipboard image write unsupported');
  } catch {
    announce('Clipboard blocked — use Download PNG or Attach');
  }
}

btnCopy.addEventListener('click', () => {
  void copyPng();
});

// History popover
async function loadRecentSketches(): Promise<void> {
  historyList.innerHTML = '<p class="history-empty">Loading…</p>';
  try {
    let sketches: SketchMeta[] = [];
    if (mcpApp) {
      const res = await mcpApp.callServerTool({
        name: 'app_list_sketches',
        arguments: { limit: 12 },
      });
      const sc = res.structuredContent as { sketches?: SketchMeta[] } | undefined;
      sketches = sc?.sketches ?? [];
    } else {
      const resp = await fetch('/api/sketches', { headers: apiHeaders() });
      const data = (await resp.json()) as { sketches?: SketchMeta[] };
      sketches = data.sketches ?? [];
    }

    if (sketches.length === 0) {
      historyList.innerHTML = '<p class="history-empty">No saved sketches yet.</p>';
      return;
    }

    historyList.innerHTML = '';
    for (const sk of sketches) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'history-item';
      const title = document.createElement('span');
      title.className = 'history-item-title';
      title.textContent = sk.title;
      const meta = document.createElement('span');
      meta.className = 'history-item-meta';
      meta.textContent = `${sk.width}×${sk.height}${sk.note ? ` · ${sk.note.slice(0, 36)}` : ''}`;
      btn.append(title, meta);
      btn.addEventListener('click', async () => {
        historyPopover.hidePopover?.();
        await reopenSketch(sk.id);
      });
      historyList.appendChild(btn);
    }
  } catch {
    historyList.innerHTML = '<p class="history-empty">Could not load history.</p>';
  }
}

async function reopenSketch(id: string): Promise<void> {
  try {
    let pngDataUrl: string | undefined;
    let sketch: SketchMeta | undefined;
    if (mcpApp) {
      const res = await mcpApp.callServerTool({
        name: 'app_load_sketch',
        arguments: { id },
      });
      const sc = res.structuredContent as
        | { sketch?: SketchMeta; pngDataUrl?: string }
        | undefined;
      sketch = sc?.sketch;
      pngDataUrl = sc?.pngDataUrl;
    } else {
      const resp = await fetch(`/api/sketch/${encodeURIComponent(id)}`, {
        headers: apiHeaders(),
      });
      const data = (await resp.json()) as { sketch?: SketchMeta; pngDataUrl?: string };
      sketch = data.sketch;
      pngDataUrl = data.pngDataUrl;
    }
    if (!pngDataUrl) throw new Error('Missing image');
    engine.clearInk();
    await engine.setBackgroundFromDataUrl(pngDataUrl);
    if (sketch) {
      currentSketchId = sketch.id;
      currentTitle = sketch.title;
      noteInput.value = sketch.note;
    }
    announce('Loaded sketch onto canvas');
  } catch {
    announce('Could not open sketch');
  }
}

menuHistory.addEventListener('click', () => {
  morePopover.hidePopover?.();
  if (historyPopover.showPopover) {
    historyPopover.showPopover();
  }
  void loadRecentSketches();
});

// Attach / Save action
async function attachOrSave(): Promise<void> {
  commitInlineText();
  if (engine.isEmpty()) {
    announce('Draw something or add a screenshot first');
    return;
  }

  btnAttach.disabled = true;
  attachLabel.textContent = 'Saving…';

  try {
    const { dataUrl, width, height } = engine.exportPngDataUrl();
    const note = noteInput.value.trim();

    if (mcpApp) {
      const saveRes = await mcpApp.callServerTool({
        name: 'app_save_sketch',
        arguments: {
          id: currentSketchId,
          title: currentTitle,
          note,
          width,
          height,
          pngDataUrl: dataUrl,
        },
      });
      const record = saveRes.structuredContent as SketchMeta | undefined;
      if (!record) {
        throw new Error('Server did not return saved sketch metadata.');
      }
      currentSketchId = record.id;

      const caps = mcpApp.getHostCapabilities();
      if (caps?.updateModelContext) {
        const textLines = [
          `Visual sketch attached: "${record.title}" (${record.width}×${record.height}).`,
          note ? `User note: ${note}` : null,
          `Saved PNG path: ${record.pngPath}`,
        ].filter(Boolean);

        await mcpApp.updateModelContext({
          content: [
            {
              type: 'resource_link',
              uri: record.resourceUri,
              name: `${record.id}.png`,
              title: `Sketch: ${record.title}`,
              mimeType: 'image/png',
            },
            {
              type: 'text',
              text: textLines.join('\n'),
              _meta: {
                'com.google.antigravity/ui': {
                  label: `Sketch: ${record.title}`,
                  description: note || `${record.width}×${record.height} PNG`,
                },
              },
            },
          ],
        });
        attachIcon.innerHTML = icons.check;
        attachLabel.textContent = 'Attached';
        announce('Attached to your next prompt!');
      } else {
        attachIcon.innerHTML = icons.check;
        attachLabel.textContent = 'Saved';
        announce(`Saved (${record.pngPath}) — ask the assistant to view latest sketch`);
      }
    } else {
      // Standalone CLI mode
      const resp = await fetch('/api/save', {
        method: 'POST',
        headers: apiHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          id: currentSketchId,
          title: currentTitle,
          note,
          width,
          height,
          pngDataUrl: dataUrl,
        }),
      });
      const data = (await resp.json()) as {
        sketch?: SketchMeta;
        copiedPath?: boolean;
        error?: string;
      };
      if (!resp.ok || !data.sketch) {
        throw new Error(data.error ?? 'Save failed');
      }
      currentSketchId = data.sketch.id;
      attachIcon.innerHTML = icons.check;
      attachLabel.textContent = 'Saved';
      announce(
        data.copiedPath
          ? 'Saved PNG & copied path to clipboard!'
          : `Saved to ${data.sketch.pngPath}`,
        4000,
      );
    }

    window.setTimeout(() => {
      attachIcon.innerHTML = icons.send;
      attachLabel.textContent = isStandalone ? 'Save PNG' : 'Attach';
    }, 2200);
  } catch (err) {
    attachIcon.innerHTML = icons.send;
    attachLabel.textContent = isStandalone ? 'Save PNG' : 'Attach';
    announce(
      `Failed: ${err instanceof Error ? err.message : String(err)}`,
      4000,
    );
  } finally {
    btnAttach.disabled = false;
  }
}

btnAttach.addEventListener('click', () => {
  void attachOrSave();
});

// Keyboard shortcuts
window.addEventListener('keydown', (e) => {
  const target = e.target as HTMLElement | null;
  const typing =
    target?.tagName === 'INPUT' || target?.tagName === 'TEXTAREA';

  if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
    e.preventDefault();
    void attachOrSave();
    return;
  }

  if (typing) return;

  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
    e.preventDefault();
    if (e.shiftKey) engine.redo();
    else engine.undo();
    return;
  }
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'y') {
    e.preventDefault();
    engine.redo();
    return;
  }

  switch (e.key.toLowerCase()) {
    case 'p':
      selectTool('pen');
      break;
    case 'h':
      selectTool('highlighter');
      break;
    case 'e':
      selectTool('eraser');
      break;
    case 'r':
      selectTool('rect');
      break;
    case 'o':
      selectTool('ellipse');
      break;
    case 'a':
      selectTool('arrow');
      break;
    case 't':
      selectTool('text');
      break;
    case '[': {
      const next = Math.max(2, Number(strokeSlider.value) - 1);
      strokeSlider.value = String(next);
      engine.setSize(next);
      strokeSizeVal.textContent = `${next} px`;
      break;
    }
    case ']': {
      const next = Math.min(20, Number(strokeSlider.value) + 1);
      strokeSlider.value = String(next);
      engine.setSize(next);
      strokeSizeVal.textContent = `${next} px`;
      break;
    }
    default:
      break;
  }
});

// Popover positioning fallback (only where CSS anchor positioning isn't supported)
const popoverPairs: Array<[HTMLButtonElement, HTMLDivElement, boolean]> = [
  [styleTrigger, stylePopover, false],
  [moreTrigger, morePopover, true],
  [moreTrigger, historyPopover, true],
];

for (const [trigger, pop, alignEnd] of popoverPairs) {
  pop.addEventListener('toggle', (event) => {
    const toggleEv = event as ToggleEvent;
    const isOpen = toggleEv.newState === 'open';
    if (pop !== historyPopover) {
      trigger.setAttribute('aria-expanded', String(isOpen));
    }
    if (!isOpen || CSS.supports('position-area', 'block-end')) return;
    const t = trigger.getBoundingClientRect();
    const p = pop.getBoundingClientRect();
    const top = Math.min(t.bottom + 6, window.innerHeight - p.height - 8);
    const left = alignEnd
      ? Math.max(8, Math.min(t.right - p.width, window.innerWidth - p.width - 8))
      : Math.max(8, Math.min(t.left, window.innerWidth - p.width - 8));
    pop.style.top = `${top}px`;
    pop.style.left = `${left}px`;
  });
}

// Focusgroup roving-tabindex fallback for browsers without native focusgroup
if (!('focusGroup' in HTMLElement.prototype)) {
  const items = Array.from(toolbar.querySelectorAll<HTMLButtonElement>('button'));
  items.forEach((b, i) => {
    b.tabIndex = i === 0 ? 0 : -1;
  });
  toolbar.addEventListener('focusin', ({ target }) => {
    if (target instanceof HTMLButtonElement && items.includes(target)) {
      items.forEach((b) => {
        b.tabIndex = b === target ? 0 : -1;
      });
    }
  });
  toolbar.addEventListener('keydown', (e) => {
    const active = document.activeElement as HTMLButtonElement | null;
    const idx = active ? items.indexOf(active) : -1;
    if (idx === -1) return;
    let next = -1;
    if (e.key === 'ArrowRight') next = (idx + 1) % items.length;
    else if (e.key === 'ArrowLeft') next = (idx - 1 + items.length) % items.length;
    else if (e.key === 'Home') next = 0;
    else if (e.key === 'End') next = items.length - 1;
    if (next !== -1) {
      e.preventDefault();
      items[next].focus();
    }
  });
}

// ---- Apply incoming open_canvas payload ----
async function applyOpenPayload(payload?: OpenCanvasPayload): Promise<void> {
  if (!payload) return;
  if (payload.sketchId) currentSketchId = payload.sketchId;
  if (payload.title) currentTitle = payload.title;
  if (payload.hint) noteInput.placeholder = payload.hint;
  if (payload.note && !noteInput.value) noteInput.value = payload.note;
  if (payload.backgroundDataUrl) {
    try {
      await engine.setBackgroundFromDataUrl(payload.backgroundDataUrl);
    } catch {
      announce('Could not load initial background image');
    }
  }
  if (payload.warning) {
    announce(payload.warning, 4000);
  }
}

// ---- Bootstrap MCP Apps or Standalone mode ----
async function boot(): Promise<void> {
  if (isStandalone) {
    attachLabel.textContent = 'Save PNG';
    if (window.__SHOWME_INIT__?.note) {
      noteInput.placeholder = window.__SHOWME_INIT__.note;
    }
    return;
  }

  const app = new App({ name: 'ShowMe Canvas', version: '0.2.2' }, {});
  mcpApp = app;

  // Register handlers BEFORE connect() so no initial notification is missed.
  app.ontoolinput = ({ arguments: args }) => {
    const a = args as { title?: string; prompt?: string } | undefined;
    if (a?.title) currentTitle = a.title;
    if (a?.prompt) noteInput.placeholder = a.prompt;
  };

  app.ontoolresult = (result) => {
    const payload = result.structuredContent as OpenCanvasPayload | undefined;
    void applyOpenPayload(payload);
  };

  app.onhostcontextchanged = (ctx) => {
    if (ctx.theme) applyDocumentTheme(ctx.theme);
    if (ctx.styles?.variables) applyHostStyleVariables(ctx.styles.variables);
  };

  try {
    await app.connect();
    const ctx = app.getHostContext();
    if (ctx?.theme) applyDocumentTheme(ctx.theme);
    if (ctx?.styles?.variables) applyHostStyleVariables(ctx.styles.variables);
  } catch {
    // Graceful fallback if opened outside an MCP Apps host iframe
    mcpApp = null;
    attachLabel.textContent = 'Save PNG';
  }
}

void boot();
