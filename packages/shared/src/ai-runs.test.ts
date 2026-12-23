import { describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import { createObject, getObject, listObjects, patchObject } from './board-doc.js';
import { canUndoAiRun, listAiRuns, recordAiRun, undoAiRun, type AiRun } from './ai-runs.js';

const note = (x: number) => ({ type: 'sticky', x, y: 0, w: 100, h: 100, text: 'n' }) as const;

function sync(a: Y.Doc, b: Y.Doc) {
  Y.applyUpdate(b, Y.encodeStateAsUpdate(a));
  Y.applyUpdate(a, Y.encodeStateAsUpdate(b));
}

/** A board where the AI grouped two loose notes into a new frame. */
function groupedBoard() {
  const doc = new Y.Doc();
  const a = createObject(doc, note(10));
  const b = createObject(doc, note(20));
  const frame = createObject(doc, { type: 'frame', x: 0, y: 0, w: 500, h: 500, text: 'Theme' });
  patchObject(doc, a.id, { x: 100, y: 100, parentId: frame.id });
  patchObject(doc, b.id, { x: 140, y: 100, parentId: frame.id });
  const run: AiRun = {
    id: 'job-1',
    kind: 'cluster',
    by: 'Ada',
    at: 1000,
    created: [frame.id],
    moved: [
      { id: a.id, x: 10, y: 0 },
      { id: b.id, x: 20, y: 0 },
    ],
  };
  recordAiRun(doc, run);
  return { doc, a, b, frame, run };
}

describe('AI runs', () => {
  it('puts the board back as it was: frame gone, notes home and out of the frame', () => {
    const { doc, a, b, frame, run } = groupedBoard();
    expect(undoAiRun(doc, run)).toBe(true);
    expect(getObject(doc, frame.id)).toBeNull();
    expect(getObject(doc, a.id)).toMatchObject({ x: 10, y: 0 });
    expect(getObject(doc, a.id)?.parentId).toBeUndefined();
    expect(getObject(doc, b.id)).toMatchObject({ x: 20, y: 0 });
    expect(listObjects(doc)).toHaveLength(2);
  });

  it('also removes arrows attached to what the AI added', () => {
    const { doc, a, frame, run } = groupedBoard();
    createObject(doc, { type: 'connector', x: 0, y: 0, w: 1, h: 1, fromId: a.id, toId: frame.id });
    undoAiRun(doc, run);
    expect(listObjects(doc).some((o) => o.type === 'connector')).toBe(false);
  });

  it('works for somebody else, on another copy of the board, and everyone sees it', () => {
    const { doc, a, frame } = groupedBoard();
    const other = new Y.Doc();
    sync(doc, other);

    const run = listAiRuns(other)[0]!;
    expect(run.by).toBe('Ada');
    expect(canUndoAiRun(other, run)).toBe(true);
    undoAiRun(other, run);

    sync(other, doc);
    expect(getObject(doc, frame.id)).toBeNull();
    expect(getObject(doc, a.id)?.parentId).toBeUndefined();
    expect(canUndoAiRun(doc, run)).toBe(false);
  });

  it('does nothing a second time, and skips notes that were deleted meanwhile', () => {
    const { doc, b, run } = groupedBoard();
    doc.transact(() => doc.getMap('objects').delete(b.id));
    expect(undoAiRun(doc, run)).toBe(true);
    expect(undoAiRun(doc, run)).toBe(false);
    expect(getObject(doc, b.id)).toBeNull();
  });

  it('keeps what people added after the AI finished', () => {
    const { doc, run } = groupedBoard();
    const later = createObject(doc, note(900));
    undoAiRun(doc, run);
    expect(getObject(doc, later.id)).not.toBeNull();
  });

  it('lists runs oldest first', () => {
    const doc = new Y.Doc();
    recordAiRun(doc, { id: 'b', kind: 'diagram', by: 'x', at: 2, created: [], moved: [] });
    recordAiRun(doc, { id: 'a', kind: 'cluster', by: 'x', at: 1, created: [], moved: [] });
    expect(listAiRuns(doc).map((r) => r.id)).toEqual(['a', 'b']);
  });
});
