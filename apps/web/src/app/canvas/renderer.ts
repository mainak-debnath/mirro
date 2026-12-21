import type { BoardObject } from '@mirro/shared';
import type { Presence } from './board-store';
import {
  FRAME_HEADER,
  HANDLE_NAMES,
  connectorEndpoints,
  handlePosition,
  intersects,
  rectOf,
  type Point,
  type Rect,
} from './geometry';
import { DEFAULT_SHAPE_COLOR, DEFAULT_STICKY_COLOR } from './palette';
import type { Viewport } from './viewport';

const FONT_FAMILY = 'Inter, system-ui, -apple-system, "Segoe UI", sans-serif';
const ACCENT = '#5b5bf0';
const INK = '#2b2f45';
const HANDLE_SIZE = 10;

/** Everything the renderer needs to draw one frame; owned and updated by the controller. */
export interface Scene {
  objects: readonly BoardObject[];
  lookup: (id: string) => BoardObject | undefined;
  selection: ReadonlySet<string>;
  /** Object whose text is being edited in the overlay textarea (drawn without its own text). */
  editingId: string | null;
  marquee: Rect | null;
  /** A shape being drawn by dragging with a creation tool. */
  draftShape: { type: BoardObject['type']; rect: Rect } | null;
  draftConnector: { from: Point; to: Point } | null;
  /** Object a connector would attach to if released now. */
  connectTarget: string | null;
  presence: readonly Presence[];
  showHandles: boolean;
}

/**
 * Paints the board onto a 2D canvas. It only draws what is on screen, so a board with
 * thousands of objects stays smooth while panning: cost depends on what you can see,
 * not on how big the board is.
 */
export class Renderer {
  private readonly ctx: CanvasRenderingContext2D;
  private readonly wrapCache = new Map<string, string[]>();

  constructor(private readonly canvas: HTMLCanvasElement) {
    this.ctx = canvas.getContext('2d')!;
  }

  render(scene: Scene, view: Viewport, width: number, height: number): void {
    const { ctx } = this;
    const dpr = window.devicePixelRatio || 1;

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);
    ctx.fillStyle = '#f4f5fa';
    ctx.fillRect(0, 0, width, height);
    this.drawGrid(view, width, height);

    // World space from here on.
    ctx.setTransform(
      dpr * view.scale,
      0,
      0,
      dpr * view.scale,
      -view.x * view.scale * dpr,
      -view.y * view.scale * dpr,
    );

    const visible = view.visibleWorldRect(width, height);
    const margin = 40 / view.scale;
    const viewRect: Rect = {
      x: visible.x - margin,
      y: visible.y - margin,
      w: visible.w + margin * 2,
      h: visible.h + margin * 2,
    };

    const showText = view.scale >= 0.3;
    for (const object of scene.objects) {
      if (object.type === 'connector') continue;
      if (!intersects(rectOf(object), viewRect)) continue;
      this.drawObject(object, showText && object.id !== scene.editingId);
    }
    for (const object of scene.objects) {
      if (object.type !== 'connector') continue;
      this.drawConnector(object, scene, view.scale);
    }

    this.drawSelection(scene, view.scale);
    this.drawDrafts(scene, view.scale);

    // Back to screen space for things that must stay a constant size.
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (scene.marquee) this.drawMarquee(scene.marquee, view);
    this.drawCursors(scene.presence, view);
  }

  // ---- background ----------------------------------------------------------

  private drawGrid(view: Viewport, width: number, height: number): void {
    const { ctx } = this;
    let spacing = 24 * view.scale;
    if (spacing < 8) return;
    while (spacing < 16) spacing *= 2;
    const offsetX = -((view.x * view.scale) % spacing);
    const offsetY = -((view.y * view.scale) % spacing);
    ctx.fillStyle = '#d3d7e6';
    for (let x = offsetX; x < width; x += spacing) {
      for (let y = offsetY; y < height; y += spacing) ctx.fillRect(x, y, 1.5, 1.5);
    }
  }

  // ---- objects -------------------------------------------------------------

  private drawObject(object: BoardObject, showText: boolean): void {
    const { ctx } = this;
    const { x, y, w, h } = object;

    switch (object.type) {
      case 'sticky': {
        ctx.save();
        ctx.shadowColor = 'rgba(20, 23, 43, 0.18)';
        ctx.shadowBlur = 14;
        ctx.shadowOffsetY = 5;
        ctx.fillStyle = object.color ?? DEFAULT_STICKY_COLOR;
        this.roundRect(x, y, w, h, 8);
        ctx.fill();
        ctx.restore();
        if (showText) this.drawText(object, 17, 14, 'left', INK);
        break;
      }
      case 'rect': {
        ctx.save();
        ctx.shadowColor = 'rgba(20, 23, 43, 0.1)';
        ctx.shadowBlur = 8;
        ctx.shadowOffsetY = 2;
        ctx.fillStyle = object.color ?? DEFAULT_SHAPE_COLOR;
        this.roundRect(x, y, w, h, 10);
        ctx.fill();
        ctx.restore();
        ctx.strokeStyle = '#4b5170';
        ctx.lineWidth = 1.75;
        ctx.stroke();
        if (showText) this.drawText(object, 16, 10, 'center', INK);
        break;
      }
      case 'ellipse': {
        ctx.save();
        ctx.shadowColor = 'rgba(20, 23, 43, 0.1)';
        ctx.shadowBlur = 8;
        ctx.shadowOffsetY = 2;
        ctx.fillStyle = object.color ?? DEFAULT_SHAPE_COLOR;
        ctx.beginPath();
        ctx.ellipse(x + w / 2, y + h / 2, w / 2, h / 2, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
        ctx.strokeStyle = '#4b5170';
        ctx.lineWidth = 1.75;
        ctx.stroke();
        if (showText) this.drawText(object, 16, w * 0.15, 'center', INK);
        break;
      }
      case 'text': {
        if (showText) this.drawText(object, 20, 4, 'left', INK);
        break;
      }
      case 'frame': {
        ctx.fillStyle = 'rgba(91, 91, 240, 0.045)';
        this.roundRect(x, y, w, h, 12);
        ctx.fill();
        // Title bar
        ctx.save();
        this.roundRect(x, y, w, h, 12);
        ctx.clip();
        ctx.fillStyle = 'rgba(91, 91, 240, 0.12)';
        ctx.fillRect(x, y, w, FRAME_HEADER);
        ctx.restore();
        ctx.strokeStyle = 'rgba(91, 91, 240, 0.55)';
        ctx.lineWidth = 1.5;
        this.roundRect(x, y, w, h, 12);
        ctx.stroke();
        if (showText) {
          ctx.font = `600 14px ${FONT_FAMILY}`;
          ctx.textBaseline = 'middle';
          ctx.textAlign = 'left';
          ctx.fillStyle = object.text ? '#3f3fc4' : 'rgba(63, 63, 196, 0.5)';
          ctx.fillText(
            this.truncate(object.text || 'Untitled frame', w - 24),
            x + 12,
            y + FRAME_HEADER / 2 + 1,
          );
        }
        break;
      }
      default:
        break;
    }
  }

  private drawText(
    object: BoardObject,
    fontSize: number,
    padding: number,
    align: 'left' | 'center',
    color: string,
  ): void {
    const { ctx } = this;
    if (!object.text) return;
    ctx.font = `${fontSize}px ${FONT_FAMILY}`;
    ctx.fillStyle = color;
    ctx.textBaseline = 'top';
    ctx.textAlign = align;

    const maxWidth = Math.max(10, object.w - padding * 2);
    const lines = this.wrap(object.text, maxWidth, ctx.font);
    const lineHeight = fontSize * 1.3;
    const total = lines.length * lineHeight;
    const startY =
      align === 'center'
        ? object.y + Math.max(padding, (object.h - total) / 2)
        : object.y + padding;
    const anchorX = align === 'center' ? object.x + object.w / 2 : object.x + padding;

    ctx.save();
    ctx.beginPath();
    ctx.rect(object.x, object.y, object.w, object.h);
    ctx.clip();
    lines.forEach((line, index) => ctx.fillText(line, anchorX, startY + index * lineHeight));
    ctx.restore();
  }

  /** Splits text into lines that fit `maxWidth`, honouring explicit line breaks. */
  private wrap(text: string, maxWidth: number, font: string): string[] {
    const key = `${font}|${Math.round(maxWidth)}|${text}`;
    const cached = this.wrapCache.get(key);
    if (cached) return cached;

    const { ctx } = this;
    const lines: string[] = [];
    for (const paragraph of text.split('\n')) {
      let line = '';
      for (const word of paragraph.split(' ')) {
        const attempt = line ? `${line} ${word}` : word;
        if (line && ctx.measureText(attempt).width > maxWidth) {
          lines.push(line);
          line = word;
        } else {
          line = attempt;
        }
      }
      lines.push(line);
    }

    if (this.wrapCache.size > 4000) this.wrapCache.clear();
    this.wrapCache.set(key, lines);
    return lines;
  }

  private truncate(text: string, maxWidth: number): string {
    const { ctx } = this;
    if (ctx.measureText(text).width <= maxWidth) return text;
    let result = text;
    while (result.length > 1 && ctx.measureText(`${result}…`).width > maxWidth)
      result = result.slice(0, -1);
    return `${result}…`;
  }

  private drawConnector(object: BoardObject, scene: Scene, scale: number): void {
    const { ctx } = this;
    const { a, b } = connectorEndpoints(object, scene.lookup);
    const selected = scene.selection.has(object.id);

    ctx.strokeStyle = selected ? ACCENT : '#4b5170';
    ctx.fillStyle = ctx.strokeStyle;
    ctx.lineWidth = (selected ? 3 : 2) / Math.min(1, scale + 0.5);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.stroke();

    const angle = Math.atan2(b.y - a.y, b.x - a.x);
    const head = 12;
    ctx.beginPath();
    ctx.moveTo(b.x, b.y);
    ctx.lineTo(b.x - head * Math.cos(angle - 0.4), b.y - head * Math.sin(angle - 0.4));
    ctx.lineTo(b.x - head * Math.cos(angle + 0.4), b.y - head * Math.sin(angle + 0.4));
    ctx.closePath();
    ctx.fill();
  }

  // ---- overlays ------------------------------------------------------------

  private drawSelection(scene: Scene, scale: number): void {
    const { ctx } = this;
    ctx.strokeStyle = ACCENT;
    ctx.lineWidth = 2 / scale;

    for (const id of scene.selection) {
      const object = scene.lookup(id);
      if (!object || object.type === 'connector') continue;
      this.roundRect(
        object.x - 3 / scale,
        object.y - 3 / scale,
        object.w + 6 / scale,
        object.h + 6 / scale,
        10,
      );
      ctx.stroke();
    }

    if (scene.showHandles && scene.selection.size === 1) {
      const object = scene.lookup([...scene.selection][0]!);
      if (object && object.type !== 'connector') {
        const radius = HANDLE_SIZE / 2 / scale;
        ctx.fillStyle = '#fff';
        for (const handle of HANDLE_NAMES) {
          const p = handlePosition(rectOf(object), handle);
          ctx.beginPath();
          ctx.arc(p.x, p.y, radius, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
        }
      }
    }

    if (scene.connectTarget) {
      const target = scene.lookup(scene.connectTarget);
      if (target) {
        ctx.save();
        ctx.setLineDash([6 / scale, 4 / scale]);
        ctx.strokeRect(
          target.x - 4 / scale,
          target.y - 4 / scale,
          target.w + 8 / scale,
          target.h + 8 / scale,
        );
        ctx.restore();
      }
    }
  }

  private drawDrafts(scene: Scene, scale: number): void {
    const { ctx } = this;
    ctx.strokeStyle = ACCENT;
    ctx.lineWidth = 2 / scale;
    ctx.setLineDash([6 / scale, 4 / scale]);

    if (scene.draftShape) {
      const { rect, type } = scene.draftShape;
      if (type === 'ellipse') {
        ctx.beginPath();
        ctx.ellipse(
          rect.x + rect.w / 2,
          rect.y + rect.h / 2,
          rect.w / 2,
          rect.h / 2,
          0,
          0,
          Math.PI * 2,
        );
        ctx.stroke();
      } else {
        ctx.strokeRect(rect.x, rect.y, rect.w, rect.h);
      }
    }
    if (scene.draftConnector) {
      ctx.beginPath();
      ctx.moveTo(scene.draftConnector.from.x, scene.draftConnector.from.y);
      ctx.lineTo(scene.draftConnector.to.x, scene.draftConnector.to.y);
      ctx.stroke();
    }
    ctx.setLineDash([]);
  }

  private drawMarquee(marquee: Rect, view: Viewport): void {
    const { ctx } = this;
    const topLeft = view.toScreen({ x: marquee.x, y: marquee.y });
    const w = marquee.w * view.scale;
    const h = marquee.h * view.scale;
    ctx.fillStyle = 'rgba(91, 91, 240, 0.08)';
    ctx.strokeStyle = ACCENT;
    ctx.lineWidth = 1;
    ctx.fillRect(topLeft.x, topLeft.y, w, h);
    ctx.strokeRect(topLeft.x, topLeft.y, w, h);
  }

  private drawCursors(presence: readonly Presence[], view: Viewport): void {
    const { ctx } = this;
    for (const { user, cursor } of presence) {
      if (!cursor) continue;
      const p = view.toScreen(cursor);

      ctx.fillStyle = user.color;
      ctx.beginPath();
      ctx.moveTo(p.x, p.y);
      ctx.lineTo(p.x + 4, p.y + 16);
      ctx.lineTo(p.x + 8, p.y + 11);
      ctx.lineTo(p.x + 15, p.y + 11);
      ctx.closePath();
      ctx.fill();

      ctx.font = `600 12px ${FONT_FAMILY}`;
      const width = ctx.measureText(user.name).width + 12;
      ctx.fillStyle = user.color;
      this.roundRectScreen(p.x + 12, p.y + 16, width, 20, 10);
      ctx.fill();
      ctx.fillStyle = '#fff';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(user.name, p.x + 18, p.y + 26);
    }
  }

  // ---- helpers -------------------------------------------------------------

  private roundRect(x: number, y: number, w: number, h: number, r: number): void {
    this.ctx.beginPath();
    this.ctx.roundRect(x, y, w, h, Math.min(r, w / 2, h / 2));
  }

  private roundRectScreen(x: number, y: number, w: number, h: number, r: number): void {
    this.roundRect(x, y, w, h, r);
  }
}
