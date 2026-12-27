export type ToolId =
  | 'pen'
  | 'highlighter'
  | 'eraser'
  | 'rect'
  | 'ellipse'
  | 'arrow'
  | 'text';

export type PaperTheme = 'light' | 'warm' | 'dark';

export interface Point {
  x: number;
  y: number;
  pressure: number;
}

interface StrokeOp {
  kind: 'stroke';
  tool: 'pen' | 'highlighter' | 'eraser';
  color: string;
  size: number;
  points: Point[];
}

interface ShapeOp {
  kind: 'rect' | 'ellipse' | 'arrow';
  color: string;
  size: number;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

interface TextOp {
  kind: 'text';
  color: string;
  size: number;
  x: number;
  y: number;
  text: string;
}

export type CanvasOp = StrokeOp | ShapeOp | TextOp;

const PAPER_COLORS: Record<PaperTheme, string> = {
  light: '#ffffff',
  warm: '#faf7f2',
  dark: '#18181b',
};

const DOT_COLORS: Record<PaperTheme, string> = {
  light: 'rgba(15, 23, 42, 0.12)',
  warm: 'rgba(87, 68, 46, 0.14)',
  dark: 'rgba(255, 255, 255, 0.12)',
};

export interface CanvasStateChange {
  canUndo: boolean;
  canRedo: boolean;
  isEmpty: boolean;
  hasBackground: boolean;
  penDetected: boolean;
  penOnly: boolean;
}

export class ShowMeEngine {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private inkCanvas: HTMLCanvasElement;
  private inkCtx: CanvasRenderingContext2D;

  private ops: CanvasOp[] = [];
  private redoStack: CanvasOp[] = [];
  private activeOp: CanvasOp | null = null;
  private activePointerId: number | null = null;

  private tool: ToolId = 'pen';
  private color = '#e11d48';
  private size = 4;
  private paper: PaperTheme = 'light';
  private showGrid = true;
  private penOnly = false;
  private penDetected = false;

  private bgImage: HTMLImageElement | null = null;

  // Logical coordinate space — stays consistent across resizes/rotations.
  private viewWidth = 1000;
  private viewHeight = 680;
  private dpr = 1;

  private onChange?: (state: CanvasStateChange) => void;
  private onRequestTextInput?: (
    clientX: number,
    clientY: number,
    boardX: number,
    boardY: number,
  ) => void;
  private onPenDetected?: () => void;

  private boundPointerDown: (e: PointerEvent) => void;
  private boundPointerMove: (e: PointerEvent) => void;
  private boundPointerUp: (e: PointerEvent) => void;
  private resizeObserver: ResizeObserver;

  constructor(
    canvas: HTMLCanvasElement,
    callbacks: {
      onChange?: (state: CanvasStateChange) => void;
      onRequestTextInput?: (
        clientX: number,
        clientY: number,
        boardX: number,
        boardY: number,
      ) => void;
      onPenDetected?: () => void;
    } = {},
  ) {
    this.canvas = canvas;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('2D canvas context unavailable.');
    this.ctx = ctx;

    this.inkCanvas = document.createElement('canvas');
    const inkCtx = this.inkCanvas.getContext('2d');
    if (!inkCtx) throw new Error('Offscreen 2D canvas context unavailable.');
    this.inkCtx = inkCtx;

    this.onChange = callbacks.onChange;
    this.onRequestTextInput = callbacks.onRequestTextInput;
    this.onPenDetected = callbacks.onPenDetected;

    this.boundPointerDown = this.handlePointerDown.bind(this);
    this.boundPointerMove = this.handlePointerMove.bind(this);
    this.boundPointerUp = this.handlePointerUp.bind(this);

    canvas.addEventListener('pointerdown', this.boundPointerDown);
    canvas.addEventListener('pointermove', this.boundPointerMove);
    canvas.addEventListener('pointerup', this.boundPointerUp);
    canvas.addEventListener('pointercancel', this.boundPointerUp);
    canvas.addEventListener('pointerleave', this.boundPointerUp);

    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(canvas.parentElement ?? canvas);

    this.resize();
    this.emitChange();
  }

  destroy(): void {
    this.canvas.removeEventListener('pointerdown', this.boundPointerDown);
    this.canvas.removeEventListener('pointermove', this.boundPointerMove);
    this.canvas.removeEventListener('pointerup', this.boundPointerUp);
    this.canvas.removeEventListener('pointercancel', this.boundPointerUp);
    this.canvas.removeEventListener('pointerleave', this.boundPointerUp);
    this.resizeObserver.disconnect();
  }

  setTool(tool: ToolId): void {
    this.tool = tool;
    this.canvas.dataset.tool = tool;
  }

  getTool(): ToolId {
    return this.tool;
  }

  setColor(color: string): void {
    this.color = color;
  }

  getColor(): string {
    return this.color;
  }

  setSize(size: number): void {
    this.size = Math.max(1.5, Math.min(36, size));
  }

  getSize(): number {
    return this.size;
  }

  setPaper(paper: PaperTheme): void {
    this.paper = paper;
    this.render();
  }

  getPaper(): PaperTheme {
    return this.paper;
  }

  setShowGrid(show: boolean): void {
    this.showGrid = show;
    this.render();
  }

  getShowGrid(): boolean {
    return this.showGrid;
  }

  setPenOnly(penOnly: boolean): void {
    this.penOnly = penOnly;
    this.emitChange();
  }

  getPenOnly(): boolean {
    return this.penOnly;
  }

  addText(x: number, y: number, text: string): void {
    const clean = text.trim();
    if (!clean) return;
    this.ops.push({
      kind: 'text',
      color: this.color,
      size: Math.max(16, Math.round(this.size * 3.6 + 6)),
      x,
      y,
      text: clean,
    });
    this.redoStack = [];
    this.render();
    this.emitChange();
  }

  async setBackgroundFromDataUrl(dataUrl: string): Promise<void> {
    const img = new Image();
    img.decoding = 'async';
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(new Error('Could not decode image.'));
      img.src = dataUrl;
    });
    this.bgImage = img;
    this.render();
    this.emitChange();
  }

  async setBackgroundFromBlob(blob: Blob): Promise<void> {
    const dataUrl = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(reader.error ?? new Error('Read failed'));
      reader.readAsDataURL(blob);
    });
    await this.setBackgroundFromDataUrl(dataUrl);
  }

  clearBackground(): void {
    this.bgImage = null;
    this.render();
    this.emitChange();
  }

  clearInk(): void {
    if (this.ops.length === 0) return;
    this.ops = [];
    this.redoStack = [];
    this.activeOp = null;
    this.render();
    this.emitChange();
  }

  clearAll(): void {
    this.ops = [];
    this.redoStack = [];
    this.activeOp = null;
    this.bgImage = null;
    this.render();
    this.emitChange();
  }

  undo(): boolean {
    const popped = this.ops.pop();
    if (!popped) return false;
    this.redoStack.push(popped);
    this.render();
    this.emitChange();
    return true;
  }

  redo(): boolean {
    const popped = this.redoStack.pop();
    if (!popped) return false;
    this.ops.push(popped);
    this.render();
    this.emitChange();
    return true;
  }

  getDimensions(): { width: number; height: number } {
    return {
      width: Math.max(1, Math.round(this.viewWidth)),
      height: Math.max(1, Math.round(this.viewHeight)),
    };
  }

  isEmpty(): boolean {
    return this.ops.length === 0 && !this.bgImage && !this.activeOp;
  }

  resize(): void {
    const parent = this.canvas.parentElement ?? this.canvas;
    const rect = parent.getBoundingClientRect();
    const w = Math.max(160, Math.floor(rect.width));
    const h = Math.max(160, Math.floor(rect.height));
    const dpr = Math.min(window.devicePixelRatio || 1, 2);

    this.viewWidth = w;
    this.viewHeight = h;
    this.dpr = dpr;

    this.canvas.width = Math.round(w * dpr);
    this.canvas.height = Math.round(h * dpr);
    this.canvas.style.width = `${w}px`;
    this.canvas.style.height = `${h}px`;

    this.inkCanvas.width = this.canvas.width;
    this.inkCanvas.height = this.canvas.height;

    this.render();
  }

  private emitChange(): void {
    this.onChange?.({
      canUndo: this.ops.length > 0,
      canRedo: this.redoStack.length > 0,
      isEmpty: this.isEmpty(),
      hasBackground: Boolean(this.bgImage),
      penDetected: this.penDetected,
      penOnly: this.penOnly,
    });
  }

  private toCanvasPoint(e: PointerEvent): Point {
    const rect = this.canvas.getBoundingClientRect();
    const isPen = e.pointerType === 'pen';
    const rawPressure = e.pressure;
    const pressure = isPen
      ? rawPressure > 0
        ? Math.max(0.18, Math.min(1.25, rawPressure * 1.15))
        : 0.65
      : 0.65;
    return {
      x: e.clientX - rect.left,
      y: e.clientY - rect.top,
      pressure,
    };
  }

  private handlePointerDown(e: PointerEvent): void {
    // Only primary button for mouse; ignore secondary/context clicks.
    if (e.pointerType === 'mouse' && e.button !== 0) return;

    if (e.pointerType === 'pen' && !this.penDetected) {
      this.penDetected = true;
      this.onPenDetected?.();
      this.emitChange();
    }

    // Palm rejection when user toggled "Pen only" mode.
    if (this.penOnly && e.pointerType === 'touch') {
      return;
    }

    if (this.tool === 'text') {
      e.preventDefault();
      const pt = this.toCanvasPoint(e);
      this.onRequestTextInput?.(e.clientX, e.clientY, pt.x, pt.y);
      return;
    }

    e.preventDefault();
    this.activePointerId = e.pointerId;
    try {
      this.canvas.setPointerCapture(e.pointerId);
    } catch {
      // Capture may fail on synthetic events
    }

    const pt = this.toCanvasPoint(e);
    if (
      this.tool === 'pen' ||
      this.tool === 'highlighter' ||
      this.tool === 'eraser'
    ) {
      this.activeOp = {
        kind: 'stroke',
        tool: this.tool,
        color: this.color,
        size: this.size,
        points: [pt],
      };
    } else {
      this.activeOp = {
        kind: this.tool,
        color: this.color,
        size: this.size,
        x1: pt.x,
        y1: pt.y,
        x2: pt.x,
        y2: pt.y,
      };
    }
    this.render();
    this.emitChange();
  }

  private handlePointerMove(e: PointerEvent): void {
    if (this.activePointerId !== e.pointerId || !this.activeOp) return;
    e.preventDefault();

    if (this.activeOp.kind === 'stroke') {
      const coalesced =
        typeof e.getCoalescedEvents === 'function'
          ? e.getCoalescedEvents()
          : [e];
      const events = coalesced.length > 0 ? coalesced : [e];
      for (const ev of events) {
        const pt = this.toCanvasPoint(ev);
        const last = this.activeOp.points[this.activeOp.points.length - 1];
        if (!last || Math.hypot(pt.x - last.x, pt.y - last.y) >= 0.8) {
          this.activeOp.points.push(pt);
        }
      }
    } else if (
      this.activeOp.kind === 'rect' ||
      this.activeOp.kind === 'ellipse' ||
      this.activeOp.kind === 'arrow'
    ) {
      const pt = this.toCanvasPoint(e);
      if (e.shiftKey && (this.activeOp.kind === 'rect' || this.activeOp.kind === 'ellipse')) {
        const dx = pt.x - this.activeOp.x1;
        const dy = pt.y - this.activeOp.y1;
        const side = Math.max(Math.abs(dx), Math.abs(dy));
        this.activeOp.x2 = this.activeOp.x1 + Math.sign(dx || 1) * side;
        this.activeOp.y2 = this.activeOp.y1 + Math.sign(dy || 1) * side;
      } else {
        this.activeOp.x2 = pt.x;
        this.activeOp.y2 = pt.y;
      }
    }

    this.render();
  }

  private handlePointerUp(e: PointerEvent): void {
    if (this.activePointerId !== e.pointerId || !this.activeOp) return;
    this.activePointerId = null;

    const op = this.activeOp;
    this.activeOp = null;

    let meaningful = true;
    if (op.kind === 'rect' || op.kind === 'ellipse' || op.kind === 'arrow') {
      meaningful = Math.hypot(op.x2 - op.x1, op.y2 - op.y1) >= 4;
    }

    if (meaningful) {
      this.ops.push(op);
      this.redoStack = [];
    }

    this.render();
    this.emitChange();
  }

  private drawOp(ctx: CanvasRenderingContext2D, op: CanvasOp): void {
    ctx.save();

    if (op.kind === 'stroke') {
      const pts = op.points;
      if (pts.length === 0) {
        ctx.restore();
        return;
      }

      if (op.tool === 'eraser') {
        ctx.globalCompositeOperation = 'destination-out';
        ctx.strokeStyle = '#000000';
        ctx.fillStyle = '#000000';
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        const width = op.size * 4.5;
        if (pts.length === 1) {
          ctx.beginPath();
          ctx.arc(pts[0].x, pts[0].y, width / 2, 0, Math.PI * 2);
          ctx.fill();
        } else {
          this.strokeSmoothPath(ctx, pts, width);
        }
      } else if (op.tool === 'highlighter') {
        ctx.globalAlpha = 0.34;
        ctx.strokeStyle = op.color;
        ctx.fillStyle = op.color;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        const width = op.size * 4.2;
        if (pts.length === 1) {
          ctx.beginPath();
          ctx.arc(pts[0].x, pts[0].y, width / 2, 0, Math.PI * 2);
          ctx.fill();
        } else {
          this.strokeSmoothPath(ctx, pts, width);
        }
      } else {
        ctx.strokeStyle = op.color;
        ctx.fillStyle = op.color;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        if (pts.length === 1) {
          const r = Math.max(1, (op.size * pts[0].pressure) / 2);
          ctx.beginPath();
          ctx.arc(pts[0].x, pts[0].y, r, 0, Math.PI * 2);
          ctx.fill();
        } else {
          // Draw segment-by-segment quadratic curves so stylus pressure modulates width smoothly.
          for (let i = 0; i < pts.length - 1; i += 1) {
            const p0 = pts[i];
            const p1 = pts[i + 1];
            const midX = (p0.x + p1.x) / 2;
            const midY = (p0.y + p1.y) / 2;
            const prevMidX =
              i === 0 ? p0.x : (pts[i - 1].x + p0.x) / 2;
            const prevMidY =
              i === 0 ? p0.y : (pts[i - 1].y + p0.y) / 2;
            const pressure = (p0.pressure + p1.pressure) / 2;
            ctx.lineWidth = Math.max(1.2, op.size * pressure * 1.15);
            ctx.beginPath();
            ctx.moveTo(prevMidX, prevMidY);
            ctx.quadraticCurveTo(p0.x, p0.y, midX, midY);
            ctx.stroke();
          }
          // Final tail to the last point
          const last = pts[pts.length - 1];
          const prev = pts[pts.length - 2];
          ctx.lineWidth = Math.max(1.2, op.size * last.pressure * 1.15);
          ctx.beginPath();
          ctx.moveTo((prev.x + last.x) / 2, (prev.y + last.y) / 2);
          ctx.lineTo(last.x, last.y);
          ctx.stroke();
        }
      }
    } else if (op.kind === 'rect') {
      ctx.strokeStyle = op.color;
      ctx.lineWidth = Math.max(2, op.size);
      ctx.lineJoin = 'round';
      const x = Math.min(op.x1, op.x2);
      const y = Math.min(op.y1, op.y2);
      const w = Math.abs(op.x2 - op.x1);
      const h = Math.abs(op.y2 - op.y1);
      const r = Math.min(8, w / 4, h / 4);
      ctx.beginPath();
      ctx.roundRect(x, y, w, h, r);
      ctx.stroke();
    } else if (op.kind === 'ellipse') {
      ctx.strokeStyle = op.color;
      ctx.lineWidth = Math.max(2, op.size);
      const cx = (op.x1 + op.x2) / 2;
      const cy = (op.y1 + op.y2) / 2;
      const rx = Math.max(1, Math.abs(op.x2 - op.x1) / 2);
      const ry = Math.max(1, Math.abs(op.y2 - op.y1) / 2);
      ctx.beginPath();
      ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
      ctx.stroke();
    } else if (op.kind === 'arrow') {
      const lw = Math.max(2, op.size);
      ctx.strokeStyle = op.color;
      ctx.fillStyle = op.color;
      ctx.lineWidth = lw;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';

      const angle = Math.atan2(op.y2 - op.y1, op.x2 - op.x1);
      const headLen = Math.max(12, lw * 3.4);

      ctx.beginPath();
      ctx.moveTo(op.x1, op.y1);
      ctx.lineTo(
        op.x2 - Math.cos(angle) * (headLen * 0.45),
        op.y2 - Math.sin(angle) * (headLen * 0.45),
      );
      ctx.stroke();

      ctx.beginPath();
      ctx.moveTo(op.x2, op.y2);
      ctx.lineTo(
        op.x2 - headLen * Math.cos(angle - Math.PI / 6.5),
        op.y2 - headLen * Math.sin(angle - Math.PI / 6.5),
      );
      ctx.lineTo(
        op.x2 - headLen * Math.cos(angle + Math.PI / 6.5),
        op.y2 - headLen * Math.sin(angle + Math.PI / 6.5),
      );
      ctx.closePath();
      ctx.fill();
    } else if (op.kind === 'text') {
      ctx.font = `600 ${op.size}px system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`;
      ctx.textBaseline = 'top';
      // Subtle halo so text remains readable on top of screenshots.
      ctx.lineWidth = 4;
      ctx.lineJoin = 'round';
      ctx.strokeStyle =
        this.paper === 'dark' ? 'rgba(24,24,27,0.85)' : 'rgba(255,255,255,0.9)';
      ctx.strokeText(op.text, op.x, op.y);
      ctx.fillStyle = op.color;
      ctx.fillText(op.text, op.x, op.y);
    }

    ctx.restore();
  }

  private strokeSmoothPath(
    ctx: CanvasRenderingContext2D,
    pts: Point[],
    lineWidth: number,
  ): void {
    ctx.lineWidth = lineWidth;
    ctx.beginPath();
    ctx.moveTo(pts[0].x, pts[0].y);
    for (let i = 1; i < pts.length - 1; i += 1) {
      const midX = (pts[i].x + pts[i + 1].x) / 2;
      const midY = (pts[i].y + pts[i + 1].y) / 2;
      ctx.quadraticCurveTo(pts[i].x, pts[i].y, midX, midY);
    }
    const last = pts[pts.length - 1];
    ctx.lineTo(last.x, last.y);
    ctx.stroke();
  }

  private paintSurface(
    targetCtx: CanvasRenderingContext2D,
    includeGrid: boolean,
  ): void {
    const w = this.viewWidth;
    const h = this.viewHeight;

    targetCtx.save();
    targetCtx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);

    // 1. Paper background
    targetCtx.fillStyle = PAPER_COLORS[this.paper];
    targetCtx.fillRect(0, 0, w, h);

    // 2. Optional dot grid guide
    if (includeGrid && this.showGrid && !this.bgImage) {
      const step = 24;
      targetCtx.fillStyle = DOT_COLORS[this.paper];
      for (let y = step / 2; y < h; y += step) {
        for (let x = step / 2; x < w; x += step) {
          targetCtx.beginPath();
          targetCtx.arc(x, y, 1.15, 0, Math.PI * 2);
          targetCtx.fill();
        }
      }
    }

    // 3. Optional screenshot / background image (fitted cleanly inside viewport)
    if (this.bgImage) {
      const iw = this.bgImage.naturalWidth || 1;
      const ih = this.bgImage.naturalHeight || 1;
      const pad = 12;
      const scale = Math.min((w - pad * 2) / iw, (h - pad * 2) / ih);
      const dw = iw * scale;
      const dh = ih * scale;
      const dx = (w - dw) / 2;
      const dy = (h - dh) / 2;
      targetCtx.drawImage(this.bgImage, dx, dy, dw, dh);
    }

    // 4. Composite ink layer (eraser only affects this layer, never the screenshot!)
    this.inkCtx.save();
    this.inkCtx.setTransform(1, 0, 0, 1, 0, 0);
    this.inkCtx.clearRect(0, 0, this.inkCanvas.width, this.inkCanvas.height);
    this.inkCtx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    for (const op of this.ops) {
      this.drawOp(this.inkCtx, op);
    }
    if (this.activeOp) {
      this.drawOp(this.inkCtx, this.activeOp);
    }
    this.inkCtx.restore();

    targetCtx.setTransform(1, 0, 0, 1, 0, 0);
    targetCtx.drawImage(this.inkCanvas, 0, 0);
    targetCtx.restore();
  }

  render(): void {
    this.paintSurface(this.ctx, true);
  }

  /**
   * Export flattened PNG (without guide dots unless a screenshot is absent? Always clean
   * solid paper so vision models read the sketch with maximum clarity).
   */
  exportPngDataUrl(): { dataUrl: string; width: number; height: number } {
    const out = document.createElement('canvas');
    out.width = this.canvas.width;
    out.height = this.canvas.height;
    const outCtx = out.getContext('2d');
    if (!outCtx) throw new Error('Could not create export canvas.');

    this.paintSurface(outCtx, false);
    return {
      dataUrl: out.toDataURL('image/png'),
      width: Math.round(out.width),
      height: Math.round(out.height),
    };
  }

  async exportPngBlob(): Promise<Blob> {
    const out = document.createElement('canvas');
    out.width = this.canvas.width;
    out.height = this.canvas.height;
    const outCtx = out.getContext('2d');
    if (!outCtx) throw new Error('Could not create export canvas.');

    this.paintSurface(outCtx, false);
    return new Promise<Blob>((resolve, reject) => {
      out.toBlob(
        (blob) => {
          if (blob) resolve(blob);
          else reject(new Error('PNG export failed.'));
        },
        'image/png',
      );
    });
  }
}
