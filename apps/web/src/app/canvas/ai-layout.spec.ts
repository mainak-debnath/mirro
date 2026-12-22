import { describe, expect, it } from 'vitest';
import type { BoardObject } from '@mirro/shared';
import { freeSpot, layoutClusters, layoutDiagram, layoutSummary } from './ai-layout';

const note = (id: string, x = 0, y = 0): BoardObject => ({
  id,
  type: 'sticky',
  x,
  y,
  w: 170,
  h: 170,
  text: id,
});
const origin = { x: 100, y: 100 };

describe('layoutClusters', () => {
  it('puts each theme in its own frame, with every note inside its frame', () => {
    const notes = ['a', 'b', 'c', 'd', 'e'].map((id) => note(id));
    const frames = layoutClusters(
      notes,
      {
        themes: [
          { label: 'One', noteIds: ['a', 'b', 'c'] },
          { label: 'Two', noteIds: ['d', 'e'] },
        ],
      },
      origin,
    );
    expect(frames.map((f) => f.label)).toEqual(['One', 'Two']);
    for (const frame of frames) {
      for (const n of frame.notes) {
        expect(n.x).toBeGreaterThanOrEqual(frame.x);
        expect(n.y).toBeGreaterThanOrEqual(frame.y);
        expect(n.x + 170).toBeLessThanOrEqual(frame.x + frame.w);
        expect(n.y + 170).toBeLessThanOrEqual(frame.y + frame.h);
      }
    }
    expect(frames[1]!.x).toBeGreaterThan(frames[0]!.x + frames[0]!.w);
  });

  it('never lets two notes overlap inside a frame', () => {
    const notes = Array.from({ length: 7 }, (_, i) => note(`n${i}`));
    const [frame] = layoutClusters(
      notes,
      { themes: [{ label: 'All', noteIds: notes.map((n) => n.id) }] },
      origin,
    );
    for (const a of frame!.notes) {
      for (const b of frame!.notes) {
        if (a === b) continue;
        const apart = Math.abs(a.x - b.x) >= 170 || Math.abs(a.y - b.y) >= 170;
        expect(apart).toBe(true);
      }
    }
  });

  it('skips unknown ids and empty themes, and wraps long rows', () => {
    const notes = Array.from({ length: 24 }, (_, i) => note(`n${i}`));
    const themes = notes.map((n) => ({ label: n.id, noteIds: [n.id] }));
    themes.push({ label: 'ghost', noteIds: ['missing'] });
    const frames = layoutClusters(notes, { themes }, origin);
    expect(frames).toHaveLength(24);
    expect(new Set(frames.map((f) => f.y)).size).toBeGreaterThan(1);
  });
});

describe('layoutDiagram', () => {
  const diagram = {
    nodes: [
      { id: 'a', label: 'Start', shape: 'ellipse' as const },
      { id: 'b', label: 'Check', shape: 'rect' as const },
      { id: 'c', label: 'Yes', shape: 'rect' as const },
      { id: 'd', label: 'No', shape: 'rect' as const },
    ],
    edges: [
      { from: 'a', to: 'b' },
      { from: 'b', to: 'c' },
      { from: 'b', to: 'd' },
    ],
  };

  it('places each node below the nodes that point at it, side by side when they branch', () => {
    const { nodes } = layoutDiagram(diagram, origin);
    const at = (key: string) => nodes.find((n) => n.key === key)!;
    expect(at('b').y).toBeGreaterThan(at('a').y);
    expect(at('c').y).toBeGreaterThan(at('b').y);
    expect(at('c').y).toBe(at('d').y);
    expect(at('c').x).not.toBe(at('d').x);
  });

  it('survives cycles and drops edges to unknown nodes', () => {
    const { nodes, edges } = layoutDiagram(
      {
        nodes: diagram.nodes.slice(0, 2),
        edges: [
          { from: 'a', to: 'b' },
          { from: 'b', to: 'a' },
          { from: 'a', to: 'zzz' },
        ],
      },
      origin,
    );
    expect(nodes).toHaveLength(2);
    expect(edges).toHaveLength(2);
  });
});

describe('layoutSummary', () => {
  it('lays action items out below the text inside the frame', () => {
    const placed = layoutSummary(
      { summary: 'A short summary.', actionItems: ['One', 'Two', 'Three', 'Four', 'Five'] },
      origin,
    );
    expect(placed.actions).toHaveLength(5);
    for (const item of placed.actions) {
      expect(item.y).toBeGreaterThanOrEqual(placed.text.y + placed.text.h);
      expect(item.x + item.w).toBeLessThanOrEqual(placed.frame.x + placed.frame.w);
      expect(item.y + item.h).toBeLessThanOrEqual(placed.frame.y + placed.frame.h);
    }
  });

  it('works with no action items', () => {
    const placed = layoutSummary({ summary: 'Nothing to do.', actionItems: [] }, origin);
    expect(placed.actions).toEqual([]);
    expect(placed.frame.h).toBeGreaterThan(placed.text.h);
  });
});

describe('freeSpot', () => {
  const size = { w: 400, h: 300 };

  it('uses the wanted spot when nothing is there', () => {
    expect(freeSpot([{ x: 5000, y: 5000, w: 100, h: 100 }], { x: 0, y: 0 }, size)).toEqual({
      x: 0,
      y: -150,
    });
    expect(freeSpot([], { x: 10, y: 20 }, size)).toEqual({ x: 10, y: -130 });
  });

  it('goes below everything when the wanted spot is taken', () => {
    const existing = [
      { x: -100, y: -100, w: 200, h: 200 },
      { x: 300, y: 400, w: 100, h: 100 },
    ];
    const spot = freeSpot(existing, { x: 0, y: 0 }, size);
    expect(spot.y).toBeGreaterThan(500);
    expect(spot.x).toBe(150);
  });
});
