import { describe, expect, it } from 'vitest';
import type { BoardStore } from './board-store';
import { TEMPLATES, applyTemplate, templateById, templateSize } from './templates';

interface Made {
  id: string;
  type: string;
  x: number;
  y: number;
  parentId?: string;
  fromId?: string;
  toId?: string;
}

/** Just enough of a store to see what a template creates. */
function fakeStore() {
  const created: Made[] = [];
  const calls: string[] = [];
  const store = {
    stopCapturing: () => calls.push('stop'),
    transact: (fn: () => void) => {
      calls.push('transact');
      fn();
    },
    create: (input: Omit<Made, 'id'>) => {
      const object: Made = { ...input, id: `id${created.length}` };
      created.push(object);
      return object;
    },
  };
  return { store: store as unknown as BoardStore, created, calls };
}

describe('templates', () => {
  it('offers a user journey with five stages and doing, thinking and feeling rows', () => {
    const journey = templateById('journey');
    expect(journey?.name).toBe('User journey');
    expect(journey?.pieces.filter((p) => p.type === 'frame')).toHaveLength(5);
    expect(journey?.pieces.filter((p) => p.type === 'sticky')).toHaveLength(15);
    expect(journey?.links).toHaveLength(4);
  });

  it('has unique ids and readable names', () => {
    const ids = TEMPLATES.map((t) => t.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const t of TEMPLATES) {
      expect(t.name.length).toBeGreaterThan(2);
      expect(t.pieces.length).toBeGreaterThan(0);
    }
  });

  it('refers only to pieces that exist', () => {
    for (const t of TEMPLATES) {
      const keys = new Set(t.pieces.map((p) => p.key));
      expect(keys.size).toBe(t.pieces.length);
      for (const p of t.pieces) if (p.parent) expect(keys.has(p.parent)).toBe(true);
      for (const l of t.links) {
        expect(keys.has(l.from)).toBe(true);
        expect(keys.has(l.to)).toBe(true);
      }
    }
  });

  it('finds a template by id and ignores unknown ids', () => {
    expect(templateById('retro')?.name).toBe('Retrospective');
    expect(templateById('nope')).toBeUndefined();
    expect(templateById(null)).toBeUndefined();
  });

  it('applies as one undo step, frames first, centred where asked', () => {
    const retro = templateById('retro')!;
    const { store, created, calls } = fakeStore();
    const ids = applyTemplate(store, retro, { x: 1000, y: 500 });

    expect(ids).toHaveLength(retro.pieces.length);
    expect(calls).toEqual(['stop', 'transact', 'stop']);
    expect(created.slice(0, 3).every((o) => o.type === 'frame')).toBe(true);

    const { w, h } = templateSize(retro);
    const xs = created.map((o) => o.x);
    const ys = created.map((o) => o.y);
    expect(Math.min(...xs)).toBeCloseTo(1000 - w / 2);
    expect(Math.min(...ys)).toBeCloseTo(500 - h / 2);
  });

  it('puts notes inside their frames and joins connectors to real objects', () => {
    const { store, created } = fakeStore();
    applyTemplate(store, templateById('brainstorm')!, { x: 0, y: 0 });
    const connectors = created.filter((o) => o.type === 'connector');
    expect(connectors).toHaveLength(4);
    const known = new Set(created.map((o) => o.id));
    for (const c of connectors) {
      expect(known.has(c.fromId!)).toBe(true);
      expect(known.has(c.toId!)).toBe(true);
    }

    const second = fakeStore();
    applyTemplate(second.store, templateById('kanban')!, { x: 0, y: 0 });
    const frameIds = new Set(second.created.filter((o) => o.type === 'frame').map((o) => o.id));
    const notes = second.created.filter((o) => o.type === 'sticky');
    expect(notes.every((n) => frameIds.has(n.parentId!))).toBe(true);
  });
});
