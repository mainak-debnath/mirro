import type { BoardObject } from '@mirro/shared';
import type { Presence } from './board-store';
import {
  FRAME_HEADER,
  HANDLE_NAMES,
  boundsOf,
  canRotate,
  center,
  connectorEndpoints,
  intersects,
  radiansOf,
  rectOf,
  rotateKnobPosition,
  rotatedHandlePosition,
  type Point,
  type Rect,
} from './geometry';
import { minimapMapping, minimapRect } from './minimap';
import { DEFAULT_STICKY_COLOR } from './palette';
import { readableInk, type CanvasTheme } from './theme';
import type { Viewport } from './viewport';

const FONT_FAMILY = '"Inter Variable", Inter, system-ui, -apple-system, "Segoe UI", sans-serif';
const HANDLE_SIZE = 10;
/** How quickly a remote cursor glides to its latest position (0..1 per frame). */
const CURSOR_EASING = 0.32;

/** Overrides for drawing somewhere other than the live screen (for example, an export). */
export interface RenderOptions {
  /** Canvas pixels per CSS pixel. Defaults to the screen's. */
  pixelRatio?: number;
  /** Set to false to leave out the dotted background grid. */
  grid?: boolean;
}

/** Everything the renderer needs to draw one frame; owned and updated by the controller. */
export interface Scene {
  objects: readonly BoardObject[];
  lookup: (id: string) => BoardObject | undefined;
  selection: ReadonlySet<string>;
  /** Object whose text is being edited in the overlay textarea (drawn without its own text). */
  editingId: string | null;
  hoverId: string | null;
  marquee: Rect | null;
  /** A shape being drawn by dragging with a creation tool. */
  draftShape: { type: BoardObject['type']; rect: Rect } | null;
  draftConnector: { from: Point; to: Point } | null;
  /** Object a connector would attach to if released now. */
  connectTarget: string | null;
  presence: readonly Presence[];
  showHandles: boolean;
  showMinimap: boolean;
  theme: CanvasTheme;
}

/**
 * Paints the board onto a 2D canvas. It only draws what is on screen, so a board with
 * thousands of objects stays smooth while panning: cost depends on what you can see,
 * not on how big the board is.
 */
export class Renderer {
  private readonly ctx: CanvasRenderingContext2D;
  private readonly wrapCache = new Map<string, string[]>();
  private readonly cursorPositions = new Map<number, Point>();
  private theme!: CanvasTheme;

  constructor(private readonly canvas: HTMLCanvasElement) {
    this.ctx = canvas.getContext('2d')!;
  }

  /** Draws one frame. Returns true while something is still animating (cursors gliding). */
  render(
    scene: Scene,
    view: Viewport,
    width: number,
    height: number,
    options: RenderOptions = {},
  ): boolean {
    const { ctx } = this;
    const dpr = options.pixelRatio ?? (window.devicePixelRatio || 1);
    this.theme = scene.theme;

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);
    ctx.fillStyle = this.theme.background;
    ctx.fillRect(0, 0, width, height);
    if (options.grid !== false) this.drawGrid(view, width, height);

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
      if (!intersects(boundsOf(object), viewRect)) continue;
      this.drawObject(object, showText && object.id !== scene.editingId);
    }
    for (const object of scene.objects) {
      if (object.type !== 'connector') continue;
      this.drawConnector(object, scene, view.scale);
    }

    this.drawHover(scene, view.scale);
    this.drawSelection(scene, view.scale);
    this.drawDrafts(scene, view.scale);

    // Back to screen space for things that must stay a constant size.
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (scene.marquee) this.drawMarquee(scene.marquee, view);
    if (scene.showMinimap && scene.objects.length > 0) {
      this.drawMinimap(scene, view, visible, width, height);
    }
    return this.drawCursors(scene.presence, view);
  }

  // ---- background ----------------------------------------------------------

  private drawGrid(view: Viewport, width: number, height: number): void {
    const { ctx } = this;
    let spacing = 24 * view.scale;
    if (spacing < 8) return;
    while (spacing < 16) spacing *= 2;
    const offsetX = -((view.x * view.scale) % spacing);
    const offsetY = -((view.y * view.scale) % spacing);
    ctx.fillStyle = this.theme.dot;
    for (let x = offsetX; x < width; x += spacing) {
      for (let y = offsetY; y < height; y += spacing) ctx.fillRect(x, y, 1.5, 1.5);
    }
  }

  // ---- objects -------------------------------------------------------------

  /** Runs `draw` with the canvas turned around the object's centre. */
  private withRotation(object: BoardObject, draw: () => void): void {
    if (!object.rotation) return draw();
    const { ctx } = this;
    const c = center(rectOf(object));
    ctx.save();
    ctx.translate(c.x, c.y);
    ctx.rotate(radiansOf(object));
    ctx.translate(-c.x, -c.y);
    draw();
    ctx.restore();
  }

  private drawObject(object: BoardObject, showText: boolean): void {
    this.withRotation(object, () => this.drawShape(object, showText));
  }

  private drawShape(object: BoardObject, showText: boolean): void {
    const { ctx, theme } = this;
    const { x, y, w, h } = object;

    switch (object.type) {
      case 'sticky': {
        const fill = object.color ?? DEFAULT_STICKY_COLOR;
        ctx.save();
        ctx.shadowColor = theme.shadow;
        ctx.shadowBlur = 16;
        ctx.shadowOffsetY = 6;
        ctx.fillStyle = fill;
        this.roundRect(x, y, w, h, 8);
        ctx.fill();
        ctx.restore();
        // A soft sheen so notes feel like paper, not flat boxes.
        const sheen = ctx.createLinearGradient(x, y, x, y + h);
        sheen.addColorStop(0, 'rgba(255,255,255,0.28)');
        sheen.addColorStop(0.5, 'rgba(255,255,255,0)');
        sheen.addColorStop(1, 'rgba(0,0,0,0.05)');
        ctx.fillStyle = sheen;
        this.roundRect(x, y, w, h, 8);
        ctx.fill();
        if (showText) this.drawText(object, 17, 14, 'left', readableInk(fill));
        break;
      }
      case 'rect': {
        const fill = object.color ?? theme.shapeFill;
        ctx.save();
        ctx.shadowColor = theme.shadowSoft;
        ctx.shadowBlur = 10;
        ctx.shadowOffsetY = 3;
        ctx.fillStyle = fill;
        this.roundRect(x, y, w, h, 10);
        ctx.fill();
        ctx.restore();
        ctx.strokeStyle = theme.stroke;
        ctx.lineWidth = 1.75;
        ctx.stroke();
        if (showText) this.drawText(object, 16, 10, 'center', readableInk(fill));
        break;
      }
      case 'ellipse': {
        const fill = object.color ?? theme.shapeFill;
        ctx.save();
        ctx.shadowColor = theme.shadowSoft;
        ctx.shadowBlur = 10;
        ctx.shadowOffsetY = 3;
        ctx.fillStyle = fill;
        ctx.beginPath();
        ctx.ellipse(x + w / 2, y + h / 2, w / 2, h / 2, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
        ctx.strokeStyle = theme.stroke;
        ctx.lineWidth = 1.75;
        ctx.stroke();
        if (showText) this.drawText(object, 16, w * 0.15, 'center', readableInk(fill));
        break;
      }
      case 'text': {
        if (showText) this.drawText(object, 20, 4, 'left', theme.canvasText);
        break;
      }
      case 'frame': {
        ctx.fillStyle = theme.frameTint;
        this.roundRect(x, y, w, h, 12);
        ctx.fill();
        ctx.save();
        this.roundRect(x, y, w, h, 12);
        ctx.clip();
        ctx.fillStyle = theme.frameHeader;
        ctx.fillRect(x, y, w, FRAME_HEADER);
        ctx.restore();
        ctx.strokeStyle = theme.frameBorder;
        ctx.lineWidth = 1.5;
        this.roundRect(x, y, w, h, 12);
        ctx.stroke();
        if (showText) {
          ctx.font = `600 14px ${FONT_FAMILY}`;
          ctx.textBaseline = 'middle';
          ctx.textAlign = 'left';
          ctx.globalAlpha = object.text ? 1 : 0.55;
          ctx.fillStyle = theme.frameLabel;
          ctx.fillText(
            this.truncate(object.text || 'Untitled frame', w - 24),
            x + 12,
            y + FRAME_HEADER / 2 + 1,
          );
          ctx.globalAlpha = 1;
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
    const { ctx, theme } = this;
    const { a, b } = connectorEndpoints(object, scene.lookup);
    const selected = scene.selection.has(object.id);

    ctx.strokeStyle = selected ? theme.accent : theme.stroke;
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

  private drawHover(scene: Scene, scale: number): void {
    const { ctx, theme } = this;
    const object = scene.hoverId ? scene.lookup(scene.hoverId) : undefined;
    if (!object || object.type === 'connector' || scene.selection.has(object.id)) return;
    ctx.save();
    ctx.globalAlpha = 0.55;
    ctx.strokeStyle = theme.accent;
    ctx.lineWidth = 1.5 / scale;
    this.withRotation(object, () => {
      this.roundRect(
        object.x - 3 / scale,
        object.y - 3 / scale,
        object.w + 6 / scale,
        object.h + 6 / scale,
        10,
      );
      ctx.stroke();
    });
    ctx.restore();
  }

  private drawSelection(scene: Scene, scale: number): void {
    const { ctx, theme } = this;
    ctx.strokeStyle = theme.accent;
    ctx.lineWidth = 2 / scale;

    for (const id of scene.selection) {
      const object = scene.lookup(id);
      if (!object || object.type === 'connector') continue;
      this.withRotation(object, () => {
        this.roundRect(
          object.x - 3 / scale,
          object.y - 3 / scale,
          object.w + 6 / scale,
          object.h + 6 / scale,
          10,
        );
        ctx.stroke();
      });
    }

    if (scene.showHandles && scene.selection.size === 1) {
      const object = scene.lookup([...scene.selection][0]!);
      if (object && object.type === 'connector') {
        const { a, b } = connectorEndpoints(object, scene.lookup);
        this.drawKnob(a, scale);
        this.drawKnob(b, scale);
      } else if (object) {
        for (const handle of HANDLE_NAMES) {
          this.drawKnob(rotatedHandlePosition(object, handle), scale);
        }
        if (canRotate(object)) this.drawRotateKnob(object, scale);
      }
    }

    if (scene.connectTarget) {
      const target = scene.lookup(scene.connectTarget);
      if (target) {
        ctx.save();
        ctx.setLineDash([6 / scale, 4 / scale]);
        this.withRotation(target, () => {
          this.roundRect(
            target.x - 5 / scale,
            target.y - 5 / scale,
            target.w + 10 / scale,
            target.h + 10 / scale,
            12,
          );
          ctx.stroke();
        });
        ctx.restore();
      }
    }
  }

  private drawKnob(p: Point, scale: number): void {
    const { ctx, theme } = this;
    ctx.fillStyle = theme.handleFill;
    ctx.strokeStyle = theme.accent;
    ctx.lineWidth = 2 / scale;
    ctx.beginPath();
    ctx.arc(p.x, p.y, HANDLE_SIZE / 2 / scale, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }

  /** The round handle above an object that turns it, joined to the top edge by a thin stem. */
  private drawRotateKnob(object: BoardObject, scale: number): void {
    const { ctx, theme } = this;
    const knob = rotateKnobPosition(object, scale);
    const topMiddle = this.pointOnTopEdge(object);

    ctx.strokeStyle = theme.accent;
    ctx.lineWidth = 1.5 / scale;
    ctx.beginPath();
    ctx.moveTo(topMiddle.x, topMiddle.y);
    ctx.lineTo(knob.x, knob.y);
    ctx.stroke();

    const radius = 8 / scale;
    ctx.fillStyle = theme.accent;
    ctx.beginPath();
    ctx.arc(knob.x, knob.y, radius, 0, Math.PI * 2);
    ctx.fill();

    // A small circular arrow inside the knob.
    ctx.strokeStyle = '#fff';
    ctx.fillStyle = '#fff';
    ctx.lineWidth = 1.5 / scale;
    ctx.beginPath();
    ctx.arc(knob.x, knob.y, radius * 0.5, -Math.PI * 0.8, Math.PI * 0.55);
    ctx.stroke();
    const tip = {
      x: knob.x + radius * 0.5 * Math.cos(Math.PI * 0.55),
      y: knob.y + radius * 0.5 * Math.sin(Math.PI * 0.55),
    };
    ctx.beginPath();
    ctx.moveTo(tip.x - 2.6 / scale, tip.y - 1.2 / scale);
    ctx.lineTo(tip.x + 1.6 / scale, tip.y - 2.2 / scale);
    ctx.lineTo(tip.x + 0.4 / scale, tip.y + 2.4 / scale);
    ctx.closePath();
    ctx.fill();
  }

  private pointOnTopEdge(object: BoardObject): Point {
    const c = center(rectOf(object));
    const angle = radiansOf(object);
    const top = { x: c.x, y: object.y };
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    return {
      x: c.x + (top.x - c.x) * cos - (top.y - c.y) * sin,
      y: c.y + (top.x - c.x) * sin + (top.y - c.y) * cos,
    };
  }

  private drawDrafts(scene: Scene, scale: number): void {
    const { ctx, theme } = this;
    ctx.strokeStyle = theme.accent;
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
        this.roundRect(rect.x, rect.y, rect.w, rect.h, 8);
        ctx.stroke();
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
    const { ctx, theme } = this;
    const topLeft = view.toScreen({ x: marquee.x, y: marquee.y });
    const w = marquee.w * view.scale;
    const h = marquee.h * view.scale;
    ctx.fillStyle = theme.name === 'dark' ? 'rgba(139,124,255,0.12)' : 'rgba(91,91,240,0.08)';
    ctx.strokeStyle = theme.accent;
    ctx.lineWidth = 1;
    ctx.fillRect(topLeft.x, topLeft.y, w, h);
    ctx.strokeRect(topLeft.x, topLeft.y, w, h);
  }

  // ---- minimap -------------------------------------------------------------

  private drawMinimap(
    scene: Scene,
    view: Viewport,
    visible: Rect,
    width: number,
    height: number,
  ): void {
    const { ctx, theme } = this;
    const panel = minimapRect(width, height);
    const mapping = minimapMapping(
      scene.objects.filter((o) => o.type !== 'connector').map(boundsOf),
      visible,
      panel,
    );

    ctx.save();
    ctx.shadowColor = theme.shadowSoft;
    ctx.shadowBlur = 20;
    ctx.shadowOffsetY = 6;
    ctx.fillStyle = theme.panel;
    this.roundRect(panel.x, panel.y, panel.w, panel.h, 14);
    ctx.fill();
    ctx.restore();
    ctx.strokeStyle = theme.panelBorder;
    ctx.lineWidth = 1;
    this.roundRect(panel.x, panel.y, panel.w, panel.h, 14);
    ctx.stroke();

    ctx.save();
    this.roundRect(panel.x, panel.y, panel.w, panel.h, 14);
    ctx.clip();
    for (const object of scene.objects) {
      if (object.type === 'connector') continue;
      const a = mapping.toMini({ x: object.x, y: object.y });
      const w = Math.max(2, object.w * mapping.scale);
      const h = Math.max(2, object.h * mapping.scale);
      if (object.type === 'frame') {
        ctx.strokeStyle = theme.frameBorder;
        ctx.lineWidth = 1;
        ctx.strokeRect(a.x, a.y, w, h);
      } else {
        ctx.fillStyle =
          object.color ?? (object.type === 'sticky' ? DEFAULT_STICKY_COLOR : theme.stroke);
        ctx.globalAlpha = 0.9;
        ctx.fillRect(a.x, a.y, w, h);
        ctx.globalAlpha = 1;
      }
    }

    const viewTopLeft = mapping.toMini({ x: visible.x, y: visible.y });
    const vw = visible.w * mapping.scale;
    const vh = visible.h * mapping.scale;
    ctx.fillStyle = theme.name === 'dark' ? 'rgba(139,124,255,0.16)' : 'rgba(91,91,240,0.1)';
    ctx.strokeStyle = theme.accent;
    ctx.lineWidth = 1.5;
    ctx.fillRect(viewTopLeft.x, viewTopLeft.y, vw, vh);
    ctx.strokeRect(viewTopLeft.x, viewTopLeft.y, vw, vh);
    ctx.restore();
    void view;
  }

  // ---- collaborators -------------------------------------------------------

  /** Returns true while any cursor is still gliding towards its target. */
  private drawCursors(presence: readonly Presence[], view: Viewport): boolean {
    const { ctx } = this;
    let animating = false;
    const live = new Set<number>();

    for (const { clientId, user, cursor } of presence) {
      if (!cursor) continue;
      live.add(clientId);

      const shown = this.cursorPositions.get(clientId) ?? cursor;
      const next = {
        x: shown.x + (cursor.x - shown.x) * CURSOR_EASING,
        y: shown.y + (cursor.y - shown.y) * CURSOR_EASING,
      };
      if (Math.hypot(cursor.x - next.x, cursor.y - next.y) > 0.4) animating = true;
      else {
        next.x = cursor.x;
        next.y = cursor.y;
      }
      this.cursorPositions.set(clientId, next);

      const p = view.toScreen(next);
      ctx.save();
      ctx.shadowColor = 'rgba(0,0,0,0.25)';
      ctx.shadowBlur = 6;
      ctx.shadowOffsetY = 2;
      ctx.fillStyle = user.color;
      ctx.strokeStyle = '#fff';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(p.x, p.y);
      ctx.lineTo(p.x + 4, p.y + 16);
      ctx.lineTo(p.x + 8, p.y + 11);
      ctx.lineTo(p.x + 15, p.y + 11);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();

      ctx.font = `600 12px ${FONT_FAMILY}`;
      const width = ctx.measureText(user.name).width + 14;
      ctx.fillStyle = user.color;
      this.roundRect(p.x + 12, p.y + 16, width, 22, 11);
      ctx.fill();
      ctx.fillStyle = '#fff';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(user.name, p.x + 19, p.y + 27.5);
    }

    for (const id of this.cursorPositions.keys())
      if (!live.has(id)) this.cursorPositions.delete(id);
    return animating;
  }

  // ---- helpers -------------------------------------------------------------

  private roundRect(x: number, y: number, w: number, h: number, r: number): void {
    this.ctx.beginPath();
    this.ctx.roundRect(x, y, w, h, Math.min(r, w / 2, h / 2));
  }
}
