import type { BoardObject } from '@mirro/shared';
import { describe, expect, it } from 'vitest';
import {
  boundsOf,
  canRotate,
  connectorEndpoints,
  cornersOf,
  resizeRotated,
  rotatePoint,
  rotateKnobPosition,
  rotatedHandlePosition,
  rotationToward,
  toLocal,
} from './geometry';

const box = (over: Partial<BoardObject> = {}): BoardObject => ({
  id: 'a',
  type: 'rect',
  x: 0,
  y: 0,
  w: 100,
  h: 50,
  text: '',
  ...over,
});

describe('rotation', () => {
  it('rotates a point a quarter turn clockwise around another', () => {
    const p = rotatePoint({ x: 10, y: 0 }, { x: 0, y: 0 }, Math.PI / 2);
    expect(p.x).toBeCloseTo(0);
    expect(p.y).toBeCloseTo(10);
  });

  it('maps a world point back into the object frame', () => {
    const o = box({ rotation: 90 });
    // The object's right-hand end (50, 25 from centre) points straight down once turned 90deg.
    const local = toLocal(o, { x: 50, y: 25 + 50 });
    expect(local.x).toBeCloseTo(100);
    expect(local.y).toBeCloseTo(25);
  });

  it('computes the bounds of a turned object', () => {
    const bounds = boundsOf(box({ rotation: 90 }));
    expect(bounds.w).toBeCloseTo(50);
    expect(bounds.h).toBeCloseTo(100);
    expect(boundsOf(box())).toEqual({ x: 0, y: 0, w: 100, h: 50 });
  });

  it('puts the corners where they are drawn', () => {
    const [nw] = cornersOf(box({ rotation: 180 }));
    expect(nw!.x).toBeCloseTo(100);
    expect(nw!.y).toBeCloseTo(50);
  });

  it('places the rotate knob above the top edge and turns it with the object', () => {
    const upright = rotateKnobPosition(box(), 1);
    expect(upright.x).toBeCloseTo(50);
    expect(upright.y).toBeLessThan(0);
    const turned = rotateKnobPosition(box({ rotation: 90 }), 1);
    expect(turned.x).toBeGreaterThan(100);
  });

  it('turns the object toward the pointer and snaps when asked', () => {
    const o = box();
    expect(rotationToward(o, { x: 50, y: -100 }, false)).toBeCloseTo(0);
    expect(rotationToward(o, { x: 500, y: 25 }, false)).toBeCloseTo(90);
    expect(rotationToward(o, { x: 160, y: -100 }, true) % 15).toBe(0);
  });

  it('keeps the opposite corner fixed while resizing a turned object', () => {
    const o = box({ rotation: 30 });
    const anchor = rotatedHandlePosition(o, 'nw');
    const pointer = rotatedHandlePosition(o, 'se');
    const grown = resizeRotated(o, 30, 'se', { x: pointer.x + 40, y: pointer.y + 10 });
    const after = rotatedHandlePosition({ ...o, ...grown }, 'nw');
    expect(after.x).toBeCloseTo(anchor.x);
    expect(after.y).toBeCloseTo(anchor.y);
    expect(grown.w).toBeGreaterThan(o.w);
  });

  it('matches the plain resize when the object is not turned', () => {
    const grown = resizeRotated({ x: 0, y: 0, w: 100, h: 50 }, 0, 'se', { x: 200, y: 120 });
    expect(grown).toEqual({ x: 0, y: 0, w: 200, h: 120 });
  });

  it('attaches connectors to the edge of a turned shape', () => {
    const shape = box({ id: 's', rotation: 90, x: 100, y: 0, w: 100, h: 20 });
    const connector: BoardObject = {
      id: 'c',
      type: 'connector',
      x: 0,
      y: 0,
      w: 0,
      h: 0,
      text: '',
      toId: 's',
    };
    const { b } = connectorEndpoints(connector, (id) => (id === 's' ? shape : undefined));
    // Turned upright, the 100x20 shape is 20 wide and 100 tall: its left edge is at x = 140.
    expect(b.x).toBeCloseTo(140, 0);
  });

  it('only lets sensible types turn', () => {
    expect(canRotate({ type: 'sticky' })).toBe(true);
    expect(canRotate({ type: 'frame' })).toBe(false);
    expect(canRotate({ type: 'connector' })).toBe(false);
  });
});
