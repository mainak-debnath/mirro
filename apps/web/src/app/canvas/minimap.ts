import type { Point, Rect } from './geometry';
import { unionRect } from './geometry';

/** Size and position of the minimap, in screen pixels, relative to the canvas corner. */
export const MINIMAP_SIZE = { w: 196, h: 128 };
const MARGIN_RIGHT = 14;
const MARGIN_BOTTOM = 84;
const PADDING = 10;

export const minimapRect = (canvasWidth: number, canvasHeight: number): Rect => ({
  x: canvasWidth - MARGIN_RIGHT - MINIMAP_SIZE.w,
  y: canvasHeight - MARGIN_BOTTOM - MINIMAP_SIZE.h,
  ...MINIMAP_SIZE,
});

/** Maps between world coordinates and positions inside the minimap panel. */
export interface MinimapMapping {
  toMini(p: Point): Point;
  toWorld(p: Point): Point;
  scale: number;
}

/**
 * Fits everything on the board, plus what is currently on screen, into the panel.
 * Including the viewport means you can always find your way back from empty space.
 */
export function minimapMapping(
  objectBounds: readonly Rect[],
  visible: Rect,
  panel: Rect,
): MinimapMapping {
  const content = unionRect([...objectBounds, visible])!;
  const innerW = panel.w - PADDING * 2;
  const innerH = panel.h - PADDING * 2;
  const scale = Math.min(innerW / Math.max(content.w, 1), innerH / Math.max(content.h, 1));
  const offsetX = panel.x + PADDING + (innerW - content.w * scale) / 2;
  const offsetY = panel.y + PADDING + (innerH - content.h * scale) / 2;

  return {
    scale,
    toMini: (p) => ({
      x: offsetX + (p.x - content.x) * scale,
      y: offsetY + (p.y - content.y) * scale,
    }),
    toWorld: (p) => ({
      x: content.x + (p.x - offsetX) / scale,
      y: content.y + (p.y - offsetY) / scale,
    }),
  };
}
