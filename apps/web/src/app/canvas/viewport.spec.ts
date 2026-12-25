import { describe, expect, it } from 'vitest';
import { Viewport } from './viewport';

describe('Viewport pinch', () => {
  it('zooms by how far the fingers spread, around the point between them', () => {
    const view = new Viewport();
    const between = view.toWorld({ x: 100, y: 100 });
    view.pinch(
      [
        { x: 50, y: 100 },
        { x: 150, y: 100 },
      ],
      [
        { x: 0, y: 100 },
        { x: 200, y: 100 },
      ],
    );
    expect(view.scale).toBe(2);
    expect(view.toScreen(between)).toEqual({ x: 100, y: 100 });
  });

  it('moves the board when both fingers move together', () => {
    const view = new Viewport();
    view.pinch(
      [
        { x: 10, y: 10 },
        { x: 50, y: 10 },
      ],
      [
        { x: 30, y: 40 },
        { x: 70, y: 40 },
      ],
    );
    expect(view.scale).toBe(1);
    expect(view.toScreen({ x: 0, y: 0 })).toEqual({ x: 20, y: 30 });
  });
});
