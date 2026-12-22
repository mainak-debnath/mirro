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

// ---- rotation ---------------------------------------------------------------
// Objects turn around their own centre. `rotation` is stored in degrees; the maths
// below uses radians.

/** Distance of the rotate knob from the top edge, in screen pixels. */
export const ROTATE_KNOB_OFFSET = 30;

/** Types that can be turned. Frames stay square to the board so containment stays simple. */
export const canRotate = (o: Pick<BoardObject, 'type'>): boolean =>
  o.type === 'sticky' || o.type === 'rect' || o.type === 'ellipse' || o.type === 'text';

export const radiansOf = (o: Pick<BoardObject, 'rotation'>): number =>
  ((o.rotation ?? 0) * Math.PI) / 180;

export function rotatePoint(p: Point, around: Point, radians: number): Point {
  const cos = Math.cos(radians);
  const sin = Math.sin(radians);
  const dx = p.x - around.x;
  const dy = p.y - around.y;
  return { x: around.x + dx * cos - dy * sin, y: around.y + dx * sin + dy * cos };
}

/** A world point expressed in the object's own, unrotated frame. */
export const toLocal = (o: BoardObject, p: Point): Point =>
  rotatePoint(p, center(rectOf(o)), -radiansOf(o));

/** The four corners of an object as drawn (after rotation), clockwise from top-left. */
export function cornersOf(o: BoardObject): Point[] {
  const c = center(rectOf(o));
  const angle = radiansOf(o);
  return [
    { x: o.x, y: o.y },
    { x: o.x + o.w, y: o.y },
    { x: o.x + o.w, y: o.y + o.h },
    { x: o.x, y: o.y + o.h },
  ].map((p) => rotatePoint(p, c, angle));
}

/** Smallest axis-aligned rectangle containing the object as drawn. */
export function boundsOf(o: BoardObject): Rect {
  if (!o.rotation) return rectOf(o);
  const corners = cornersOf(o);
  return unionRect(corners.map((p) => ({ x: p.x, y: p.y, w: 0, h: 0 })))!;
}

/** Where the rotate knob sits, above the middle of the top edge. */
export function rotateKnobPosition(o: BoardObject, scale: number): Point {
  const c = center(rectOf(o));
  const top = { x: c.x, y: o.y - ROTATE_KNOB_OFFSET / scale };
  return rotatePoint(top, c, radiansOf(o));
}

/** Rotation in degrees that points the knob at `pointer`, optionally snapped to 15 degrees. */
export function rotationToward(o: BoardObject, pointer: Point, snap: boolean): number {
  const c = center(rectOf(o));
  let degrees = (Math.atan2(pointer.y - c.y, pointer.x - c.x) * 180) / Math.PI + 90;
  if (snap) degrees = Math.round(degrees / 15) * 15;
  degrees = ((degrees % 360) + 360) % 360;
  return Math.round(degrees * 10) / 10;
}

/** Corner handle position as drawn, taking rotation into account. */
export function rotatedHandlePosition(o: BoardObject, handle: HandleName): Point {
  return rotatePoint(handlePosition(rectOf(o), handle), center(rectOf(o)), radiansOf(o));
}

/**
 * Like resizeRect but for a turned object: the pointer is mapped into the object's own
 * frame, the corner opposite the handle stays exactly where it is on screen, and the
 * result is the new unrotated rectangle (centre moved to match).
 */
export function resizeRotated(
  original: Rect,
  rotationDegrees: number,
  handle: HandleName,
  pointer: Point,
): Rect {
  const angle = (rotationDegrees * Math.PI) / 180;
  const oldCenter = center(original);
  const resized = resizeRect(original, handle, rotatePoint(pointer, oldCenter, -angle));
  const newCenter = rotatePoint(center(resized), oldCenter, angle);
  return {
    x: newCenter.x - resized.w / 2,
    y: newCenter.y - resized.h / 2,
    w: resized.w,
    h: resized.h,
  };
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
    a: from ? edgePointOf(from, aTowards) : freeA,
    b: to ? edgePointOf(to, bTowards) : freeB,
  };
}

/** edgePoint for an object that may be rotated. */
export function edgePointOf(o: BoardObject, target: Point): Point {
  if (!o.rotation) return edgePoint(rectOf(o), target);
  const c = center(rectOf(o));
  const angle = radiansOf(o);
  const local = edgePoint(rectOf(o), rotatePoint(target, c, -angle));
  return rotatePoint(local, c, angle);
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
