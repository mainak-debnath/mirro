import { describe, expect, it } from 'vitest';
import {
  MIN_SIZE,
  containsPoint,
  distanceToSegment,
  edgePoint,
  rectFromPoints,
  resizeRect,
  unionRect,
} from './geometry';
import { Viewport } from './viewport';

describe('geometry', () => {
  it('builds a rectangle from two corners dragged in any direction', () => {
    expect(rectFromPoints({ x: 10, y: 50 }, { x: 4, y: 20 })).toEqual({ x: 4, y: 20, w: 6, h: 30 });
  });

  it('unions rectangles and handles an empty list', () => {
    expect(unionRect([])).toBeNull();
    expect(
      unionRect([
        { x: 0, y: 0, w: 10, h: 10 },
        { x: 20, y: 5, w: 10, h: 10 },
      ]),
    ).toEqual({ x: 0, y: 0, w: 30, h: 15 });
  });

  it('keeps the opposite corner fixed when resizing', () => {
    const original = { x: 100, y: 100, w: 100, h: 100 };
    expect(resizeRect(original, 'se', { x: 260, y: 240 })).toEqual({
      x: 100,
      y: 100,
      w: 160,
      h: 140,
    });
    expect(resizeRect(original, 'nw', { x: 60, y: 80 })).toEqual({ x: 60, y: 80, w: 140, h: 120 });
  });

  it('never shrinks below the minimum size or flips inside out', () => {
    const original = { x: 100, y: 100, w: 100, h: 100 };
    const shrunk = resizeRect(original, 'se', { x: 50, y: 50 });
    expect(shrunk.w).toBe(MIN_SIZE);
    expect(shrunk.h).toBe(MIN_SIZE);
    expect(shrunk.x).toBe(100);
  });

  it('measures distance to a segment, including past its ends', () => {
    expect(distanceToSegment({ x: 5, y: 3 }, { x: 0, y: 0 }, { x: 10, y: 0 })).toBe(3);
    expect(distanceToSegment({ x: 13, y: 4 }, { x: 0, y: 0 }, { x: 10, y: 0 })).toBe(5);
  });

  it('finds where a line leaves a rectangle', () => {
    const r = { x: 0, y: 0, w: 100, h: 50 };
    expect(edgePoint(r, { x: 500, y: 25 })).toEqual({ x: 100, y: 25 });
    expect(edgePoint(r, { x: 50, y: -500 })).toEqual({ x: 50, y: 0 });
  });

  it('tests points against rectangles', () => {
    expect(containsPoint({ x: 0, y: 0, w: 10, h: 10 }, { x: 10, y: 10 })).toBe(true);
    expect(containsPoint({ x: 0, y: 0, w: 10, h: 10 }, { x: 11, y: 5 })).toBe(false);
  });
});

describe('Viewport', () => {
  it('converts between screen and world coordinates', () => {
    const view = new Viewport();
    view.x = 100;
    view.y = 50;
    view.scale = 2;
    expect(view.toWorld({ x: 20, y: 10 })).toEqual({ x: 110, y: 55 });
    expect(view.toScreen({ x: 110, y: 55 })).toEqual({ x: 20, y: 10 });
  });

  it('keeps the point under the cursor fixed while zooming', () => {
    const view = new Viewport();
    const anchor = { x: 300, y: 200 };
    const before = view.toWorld(anchor);
    view.zoomAt(anchor, 1.5);
    const after = view.toWorld(anchor);
    expect(after.x).toBeCloseTo(before.x);
    expect(after.y).toBeCloseTo(before.y);
    expect(view.scale).toBeCloseTo(1.5);
  });

  it('clamps zoom to sensible limits', () => {
    const view = new Viewport();
    view.zoomAt({ x: 0, y: 0 }, 1000);
    expect(view.scale).toBe(4);
    view.zoomAt({ x: 0, y: 0 }, 0.0001);
    expect(view.scale).toBe(0.1);
  });

  it('pans in screen pixels regardless of zoom', () => {
    const view = new Viewport();
    view.scale = 2;
    view.panBy(100, 0);
    expect(view.x).toBe(-50);
  });
});
