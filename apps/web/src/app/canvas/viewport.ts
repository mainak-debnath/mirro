import type { Point, Rect } from './geometry';

export const MIN_ZOOM = 0.1;
export const MAX_ZOOM = 4;

/**
 * The camera over the infinite board. `x` and `y` are the world coordinates shown at
 * the top-left corner of the screen, and `scale` is screen pixels per world unit.
 * The board itself has no edges: panning and zooming only move this window.
 */
export class Viewport {
  x = 0;
  y = 0;
  scale = 1;

  toWorld(screen: Point): Point {
    return { x: screen.x / this.scale + this.x, y: screen.y / this.scale + this.y };
  }

  toScreen(world: Point): Point {
    return { x: (world.x - this.x) * this.scale, y: (world.y - this.y) * this.scale };
  }

  /** Moves the camera by a distance measured in screen pixels. */
  panBy(dxScreen: number, dyScreen: number): void {
    this.x -= dxScreen / this.scale;
    this.y -= dyScreen / this.scale;
  }

  /** Zooms by `factor` while keeping the world point under `anchor` fixed on screen. */
  zoomAt(anchor: Point, factor: number): void {
    const before = this.toWorld(anchor);
    this.scale = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, this.scale * factor));
    this.x = before.x - anchor.x / this.scale;
    this.y = before.y - anchor.y / this.scale;
  }

  /** The part of the world currently visible on a screen of the given size. */
  visibleWorldRect(width: number, height: number): Rect {
    return { x: this.x, y: this.y, w: width / this.scale, h: height / this.scale };
  }

  /** Centres and scales the camera so `bounds` fills the screen with some margin. */
  fit(bounds: Rect, width: number, height: number, margin = 80): void {
    if (bounds.w <= 0 || bounds.h <= 0) {
      this.scale = 1;
      this.x = bounds.x - width / 2;
      this.y = bounds.y - height / 2;
      return;
    }
    const scale = Math.min((width - margin * 2) / bounds.w, (height - margin * 2) / bounds.h, 1.5);
    this.scale = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, scale));
    this.x = bounds.x + bounds.w / 2 - width / 2 / this.scale;
    this.y = bounds.y + bounds.h / 2 - height / 2 / this.scale;
  }
}
