import type { BoardObject } from '@mirro/shared';

/** Everything here works in world coordinates unless a name says "screen". */

export interface Point {
  x: number;
  y: number;
}

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export type HandleName = 'nw' | 'ne' | 'se' | 'sw';

export const HANDLE_NAMES: readonly HandleName[] = ['nw', 'ne', 'se', 'sw'];

/** Smallest an object may be resized to. */
export const MIN_SIZE = 24;

/** Height of a frame's title strip, which is the part of a frame you can grab. */
export const FRAME_HEADER = 28;

export const rectOf = (o: Pick<BoardObject, 'x' | 'y' | 'w' | 'h'>): Rect => ({
  x: o.x,
  y: o.y,
  w: o.w,
  h: o.h,
});

export const center = (r: Rect): Point => ({ x: r.x + r.w / 2, y: r.y + r.h / 2 });

export const containsPoint = (r: Rect, p: Point): boolean =>
  p.x >= r.x && p.x <= r.x + r.w && p.y >= r.y && p.y <= r.y + r.h;

export const intersects = (a: Rect, b: Rect): boolean =>
  a.x <= b.x + b.w && a.x + a.w >= b.x && a.y <= b.y + b.h && a.y + a.h >= b.y;

/** Rectangle spanning two corner points, whichever way the drag went. */
export function rectFromPoints(a: Point, b: Point): Rect {
  return {
    x: Math.min(a.x, b.x),
    y: Math.min(a.y, b.y),
    w: Math.abs(a.x - b.x),
    h: Math.abs(a.y - b.y),
  };
}

export function unionRect(rects: readonly Rect[]): Rect | null {
  if (rects.length === 0) return null;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const r of rects) {
    minX = Math.min(minX, r.x);
    minY = Math.min(minY, r.y);
    maxX = Math.max(maxX, r.x + r.w);
    maxY = Math.max(maxY, r.y + r.h);
  }
  return { x: minX, y: minY, w: maxX - minX, h: maxY - minY };
}

export function handlePosition(r: Rect, handle: HandleName): Point {
  return {
    x: handle === 'nw' || handle === 'sw' ? r.x : r.x + r.w,
    y: handle === 'nw' || handle === 'ne' ? r.y : r.y + r.h,
  };
}

/**
 * Returns the rectangle after dragging `handle` to `to`. The opposite corner stays
 * put; the result never gets smaller than MIN_SIZE and never flips inside out.
 */
export function resizeRect(original: Rect, handle: HandleName, to: Point): Rect {
  const anchor = handlePosition(original, oppositeHandle(handle));
  let x = to.x;
  let y = to.y;

  const dx = x - anchor.x;
  const dy = y - anchor.y;
  const signX = handle === 'nw' || handle === 'sw' ? -1 : 1;
  const signY = handle === 'nw' || handle === 'ne' ? -1 : 1;
  if (dx * signX < MIN_SIZE) x = anchor.x + signX * MIN_SIZE;
  if (dy * signY < MIN_SIZE) y = anchor.y + signY * MIN_SIZE;

  return rectFromPoints(anchor, { x, y });
}

function oppositeHandle(handle: HandleName): HandleName {
  const opposites: Record<HandleName, HandleName> = { nw: 'se', ne: 'sw', se: 'nw', sw: 'ne' };
  return opposites[handle];
}

/**
 * The two ends of a connector. An end attached to an object follows it: it sits where
 * the line towards the other end meets that object's edge. A free end uses the stored
 * coordinates (x, y) and (x2, y2), falling back to (x + w, y + h) for connectors made
 * without an explicit end point.
 */
export function connectorEndpoints(
  connector: BoardObject,
  lookup: (id: string) => BoardObject | undefined,
): { a: Point; b: Point } {
  const from = connector.fromId ? lookup(connector.fromId) : undefined;
  const to = connector.toId ? lookup(connector.toId) : undefined;
  const freeA = { x: connector.x, y: connector.y };
  const freeB = {
    x: connector.x2 ?? connector.x + connector.w,
    y: connector.y2 ?? connector.y + connector.h,
  };
  const aTowards = to ? center(rectOf(to)) : freeB;
  const bTowards = from ? center(rectOf(from)) : freeA;
  return {
    a: from ? edgePoint(rectOf(from), aTowards) : freeA,
    b: to ? edgePoint(rectOf(to), bTowards) : freeB,
  };
}

/** Distance from point `p` to the line segment `a`-`b`. */
export function distanceToSegment(p: Point, a: Point, b: Point): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lengthSquared = dx * dx + dy * dy;
  if (lengthSquared === 0) return Math.hypot(p.x - a.x, p.y - a.y);
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / lengthSquared));
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

/**
 * Where the line from the middle of `r` towards `target` leaves the rectangle.
 * Used so a connector touches the edge of a shape instead of its centre.
 */
export function edgePoint(r: Rect, target: Point): Point {
  const c = center(r);
  const dx = target.x - c.x;
  const dy = target.y - c.y;
  if (dx === 0 && dy === 0) return c;
  const scale = Math.min(
    dx === 0 ? Infinity : r.w / 2 / Math.abs(dx),
    dy === 0 ? Infinity : r.h / 2 / Math.abs(dy),
  );
  return { x: c.x + dx * scale, y: c.y + dy * scale };
}
