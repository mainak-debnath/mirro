import type { BoardObject } from '@mirro/shared';
import {
  FRAME_HEADER,
  boundsOf,
  connectorEndpoints,
  rectFromPoints,
  unionRect,
  type Rect,
} from './geometry';
import { DEFAULT_STICKY_COLOR } from './palette';
import { Renderer, type Scene } from './renderer';
import { LIGHT_THEME, readableInk, type CanvasTheme } from './theme';
import { Viewport } from './viewport';

/** Empty space left around the content so nothing touches the edge of the picture. */
const PADDING = 48;
/** Browsers refuse canvases much bigger than this on one side. */
const MAX_SIDE = 8192;

/** The area that holds every object (connectors included), with a margin. Null for an empty board. */
export function contentBounds(objects: readonly BoardObject[]): Rect | null {
  const byId = new Map(objects.map((o) => [o.id, o]));
  const lookup = (id: string) => byId.get(id);
  const rects = objects.map((o) => {
    if (o.type !== 'connector') return boundsOf(o);
    const { a, b } = connectorEndpoints(o, lookup);
    return rectFromPoints(a, b);
  });
  const union = unionRect(rects);
  if (!union) return null;
  return {
    x: union.x - PADDING,
    y: union.y - PADDING,
    w: union.w + PADDING * 2,
    h: union.h + PADDING * 2,
  };
}

/**
 * Draws the whole board onto a fresh canvas, using the same painter as the live screen so
 * the picture matches what people see. Very large boards are scaled down to fit the limit.
 */
export function renderBoardToCanvas(
  objects: readonly BoardObject[],
  theme: CanvasTheme = LIGHT_THEME,
  pixelRatio = 2,
): HTMLCanvasElement | null {
  const bounds = contentBounds(objects);
  if (!bounds) return null;

  const ratio = Math.min(pixelRatio, MAX_SIDE / Math.max(bounds.w, bounds.h));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.ceil(bounds.w * ratio));
  canvas.height = Math.max(1, Math.ceil(bounds.h * ratio));

  const byId = new Map(objects.map((o) => [o.id, o]));
  const view = new Viewport();
  view.x = bounds.x;
  view.y = bounds.y;
  view.scale = 1;

  const scene: Scene = {
    objects,
    lookup: (id) => byId.get(id),
    selection: new Set(),
    editingId: null,
    hoverId: null,
    marquee: null,
    draftShape: null,
    draftConnector: null,
    connectTarget: null,
    presence: [],
    showHandles: false,
    showMinimap: false,
    theme,
  };
  new Renderer(canvas).render(scene, view, bounds.w, bounds.h, { pixelRatio: ratio, grid: false });
  return canvas;
}

export const canvasToBlob = (canvas: HTMLCanvasElement, type: string, quality?: number) =>
  new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, quality));

// ---- SVG ---------------------------------------------------------------------

const SVG_FONT = "Inter, system-ui, -apple-system, 'Segoe UI', sans-serif";

export const escapeXml = (text: string): string =>
  text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** Greedy word wrap using an average character width; good enough where no canvas can measure. */
export function wrapText(text: string, maxWidth: number, fontSize: number): string[] {
  const perChar = fontSize * 0.55;
  const maxChars = Math.max(1, Math.floor(maxWidth / perChar));
  const lines: string[] = [];
  for (const paragraph of text.split('\n')) {
    let line = '';
    for (const word of paragraph.split(' ')) {
      const attempt = line ? `${line} ${word}` : word;
      if (line && attempt.length > maxChars) {
        lines.push(line);
        line = word;
      } else {
        line = attempt;
      }
    }
    lines.push(line);
  }
  return lines;
}

const num = (value: number): string => String(Math.round(value * 100) / 100);

function svgText(
  o: BoardObject,
  fontSize: number,
  padding: number,
  align: 'left' | 'center',
  color: string,
): string {
  if (!o.text) return '';
  const lineHeight = fontSize * 1.3;
  const fits = Math.max(1, Math.floor((o.h - padding) / lineHeight));
  const lines = wrapText(o.text, Math.max(10, o.w - padding * 2), fontSize).slice(0, fits);
  const total = lines.length * lineHeight;
  const top = align === 'center' ? o.y + Math.max(padding, (o.h - total) / 2) : o.y + padding;
  const anchorX = align === 'center' ? o.x + o.w / 2 : o.x + padding;
  const spans = lines
    .map(
      (line, i) =>
        `<tspan x="${num(anchorX)}" y="${num(top + i * lineHeight + fontSize)}">${escapeXml(line)}</tspan>`,
    )
    .join('');
  const anchor = align === 'center' ? 'middle' : 'start';
  return `<text font-family="${SVG_FONT}" font-size="${fontSize}" fill="${color}" text-anchor="${anchor}">${spans}</text>`;
}

function svgShape(o: BoardObject, theme: CanvasTheme, clipId: string): string {
  const { x, y, w, h } = o;
  switch (o.type) {
    case 'sticky': {
      const fill = o.color ?? DEFAULT_STICKY_COLOR;
      return (
        `<rect x="${num(x)}" y="${num(y)}" width="${num(w)}" height="${num(h)}" rx="8" fill="${fill}" stroke="rgba(0,0,0,0.12)"/>` +
        svgText(o, 17, 14, 'left', readableInk(fill))
      );
    }
    case 'rect': {
      const fill = o.color ?? theme.shapeFill;
      return (
        `<rect x="${num(x)}" y="${num(y)}" width="${num(w)}" height="${num(h)}" rx="10" fill="${fill}" stroke="${theme.stroke}" stroke-width="1.75"/>` +
        svgText(o, 16, 10, 'center', readableInk(fill))
      );
    }
    case 'ellipse': {
      const fill = o.color ?? theme.shapeFill;
      return (
        `<ellipse cx="${num(x + w / 2)}" cy="${num(y + h / 2)}" rx="${num(w / 2)}" ry="${num(h / 2)}" fill="${fill}" stroke="${theme.stroke}" stroke-width="1.75"/>` +
        svgText(o, 16, w * 0.15, 'center', readableInk(fill))
      );
    }
    case 'text':
      return svgText(o, 20, 4, 'left', theme.canvasText);
    case 'frame': {
      const label = escapeXml(o.text || 'Untitled frame');
      return (
        `<clipPath id="${clipId}"><rect x="${num(x)}" y="${num(y)}" width="${num(w)}" height="${num(h)}" rx="12"/></clipPath>` +
        `<rect x="${num(x)}" y="${num(y)}" width="${num(w)}" height="${num(h)}" rx="12" fill="${theme.frameTint}"/>` +
        `<rect x="${num(x)}" y="${num(y)}" width="${num(w)}" height="${FRAME_HEADER}" fill="${theme.frameHeader}" clip-path="url(#${clipId})"/>` +
        `<rect x="${num(x)}" y="${num(y)}" width="${num(w)}" height="${num(h)}" rx="12" fill="none" stroke="${theme.frameBorder}" stroke-width="1.5"/>` +
        `<text x="${num(x + 12)}" y="${num(y + FRAME_HEADER / 2 + 5)}" font-family="${SVG_FONT}" font-size="14" font-weight="600" fill="${theme.frameLabel}">${label}</text>`
      );
    }
    default:
      return '';
  }
}

function svgConnector(
  o: BoardObject,
  lookup: (id: string) => BoardObject | undefined,
  theme: CanvasTheme,
): string {
  const { a, b } = connectorEndpoints(o, lookup);
  const angle = Math.atan2(b.y - a.y, b.x - a.x);
  const head = 12;
  const left = { x: b.x - head * Math.cos(angle - 0.4), y: b.y - head * Math.sin(angle - 0.4) };
  const right = { x: b.x - head * Math.cos(angle + 0.4), y: b.y - head * Math.sin(angle + 0.4) };
  return (
    `<line x1="${num(a.x)}" y1="${num(a.y)}" x2="${num(b.x)}" y2="${num(b.y)}" stroke="${theme.stroke}" stroke-width="2" stroke-linecap="round"/>` +
    `<polygon points="${num(b.x)},${num(b.y)} ${num(left.x)},${num(left.y)} ${num(right.x)},${num(right.y)}" fill="${theme.stroke}"/>`
  );
}

/** The board as a standalone SVG document (shapes stay editable in any vector tool). */
export function boardToSvg(
  objects: readonly BoardObject[],
  theme: CanvasTheme = LIGHT_THEME,
): string | null {
  const bounds = contentBounds(objects);
  if (!bounds) return null;
  const byId = new Map(objects.map((o) => [o.id, o]));
  const lookup = (id: string) => byId.get(id);

  const shapes = objects
    .filter((o) => o.type !== 'connector')
    .map((o, i) => {
      const drawn = svgShape(o, theme, `frame-${i}`);
      if (!drawn || !o.rotation) return drawn;
      const cx = o.x + o.w / 2;
      const cy = o.y + o.h / 2;
      return `<g transform="rotate(${num(o.rotation)} ${num(cx)} ${num(cy)})">${drawn}</g>`;
    });
  const connectors = objects
    .filter((o) => o.type === 'connector')
    .map((o) => svgConnector(o, lookup, theme));

  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${num(bounds.w)}" height="${num(bounds.h)}" ` +
    `viewBox="${num(bounds.x)} ${num(bounds.y)} ${num(bounds.w)} ${num(bounds.h)}">` +
    `<rect x="${num(bounds.x)}" y="${num(bounds.y)}" width="${num(bounds.w)}" height="${num(bounds.h)}" fill="${theme.background}"/>` +
    [...shapes, ...connectors].join('') +
    `</svg>`
  );
}

/** A name that is safe to use for a downloaded file. */
export function fileNameFor(title: string, extension: string): string {
  const base = title
    .trim()
    .replace(/[^\p{L}\p{N}\-_. ]+/gu, '')
    .replace(/\s+/g, '-')
    .slice(0, 60);
  return `${base || 'board'}.${extension}`;
}

export function downloadBlob(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
