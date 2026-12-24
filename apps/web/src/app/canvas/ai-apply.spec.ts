import {
  createObject,
  getObject,
  getObjectsMap,
  listAiRuns,
  listObjects,
  patchObject,
  recordAiRun,
  undoAiRun,
  type AiJob,
  type AiRun,
  type BoardObject,
  type CreateObjectInput,
  type PatchObjectInput,
} from '@mirro/shared';
import { describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import { applyAiResult } from './ai-apply';
import type { BoardStore } from './board-store';

/**
 * Just enough of a board store, on a real Yjs document with a real undo manager, to see how
 * an AI result behaves: what Ctrl+Z does to it and what another person can do with it.
 *
 * Like the real store, `objects()` hands out cached objects that are updated in place when
 * the document changes, which is what makes holding on to them across an edit unsafe.
 */
function fakeStore(doc = new Y.Doc()) {
  const cache = new Map<string, BoardObject>();
  const refresh = () => {
    const live = new Set<string>();
    for (const object of listObjects(doc)) {
      live.add(object.id);
      const kept = cache.get(object.id);
      if (!kept) cache.set(object.id, object);
      else {
        for (const key of Object.keys(kept)) if (!(key in object)) delete (kept as never)[key];
        Object.assign(kept, object);
      }
    }
    for (const id of [...cache.keys()]) if (!live.has(id)) cache.delete(id);
  };
  getObjectsMap(doc).observeDeep(refresh);
  refresh();
  const origin = { source: 'local-user' };
  const undoManager = new Y.UndoManager(getObjectsMap(doc), {
    trackedOrigins: new Set([origin]),
    captureTimeout: 1_000_000_000,
  });
  const store = {
    stopCapturing: () => undoManager.stopCapturing(),
    transact: (fn: () => void) => doc.transact(fn, origin),
    create: (input: CreateObjectInput) => createObject(doc, input, { origin }),
    patch: (id: string, patch: PatchObjectInput) => patchObject(doc, id, patch, origin),
    get: (id: string) => getObject(doc, id) ?? undefined,
    objects: () => [...cache.values()],
    recordAiRun: (run: AiRun) => recordAiRun(doc, run, origin),
  };
  return { doc, undoManager, store: store as unknown as BoardStore };
}

const note = (text: string, x: number): CreateObjectInput => ({
  type: 'sticky',
  x,
  y: 0,
  w: 170,
  h: 170,
  text,
});

const clusterJob = (ids: string[]): AiJob =>
  ({
    id: 'job-1',
    kind: 'cluster',
    status: 'done',
    result: {
      themes: [
        { label: 'Speed', noteIds: [ids[0], ids[1]] },
        { label: 'Team', noteIds: [ids[2]] },
      ],
    },
  }) as unknown as AiJob;

function boardWithThreeNotes() {
  const fake = fakeStore();
  const ids = ['slow deploys', 'flaky tests', 'great team'].map(
    (text, i) => createObject(fake.doc, note(text, i * 200)).id,
  );
  fake.undoManager.clear();
  return { ...fake, ids };
}

describe('applyAiResult', () => {
  it('is one undo step for the person who asked, and one redo brings it back', () => {
    const { doc, undoManager, store, ids } = boardWithThreeNotes();
    const before = listObjects(doc);

    applyAiResult(store, clusterJob(ids), { x: 0, y: 0 }, [], 'Ada');
    expect(listObjects(doc).filter((o) => o.type === 'frame')).toHaveLength(2);
    expect(undoManager.undoStack).toHaveLength(1);

    undoManager.undo();
    expect(listObjects(doc)).toEqual(expect.arrayContaining(before));
    expect(listObjects(doc)).toHaveLength(before.length);
    expect(getObject(doc, ids[0]!)?.parentId).toBeUndefined();

    undoManager.redo();
    expect(listObjects(doc).filter((o) => o.type === 'frame')).toHaveLength(2);
  });

  it('takes several results off, newest first, and leaves the notes where they began', () => {
    const { doc, store, ids } = boardWithThreeNotes();
    const job = (id: string) => ({ ...clusterJob(ids), id }) as AiJob;
    applyAiResult(store, job('job-1'), { x: 0, y: 400 }, [], 'Ada');
    applyAiResult(store, job('job-2'), { x: 0, y: 900 }, [], 'Ada');
    expect(listAiRuns(doc)).toHaveLength(2);

    for (const run of listAiRuns(doc).reverse()) expect(undoAiRun(doc, run)).toBe(true);

    expect(listObjects(doc).filter((o) => o.type === 'frame')).toHaveLength(0);
    ids.forEach((id, i) => {
      expect(getObject(doc, id)).toMatchObject({ x: i * 200, y: 0 });
      expect(getObject(doc, id)?.parentId).toBeUndefined();
    });
  });

  it('writes down what it did, so somebody else can take it back', () => {
    const { doc, store, ids } = boardWithThreeNotes();
    applyAiResult(store, clusterJob(ids), { x: 0, y: 0 }, [], 'Ada');

    const [run] = listAiRuns(doc);
    expect(run).toMatchObject({ id: 'job-1', kind: 'cluster', by: 'Ada' });
    expect(run!.created).toHaveLength(2);
    expect(run!.moved.map((m) => m.id).sort()).toEqual([...ids].sort());

    // A different person's copy of the board, with its own empty undo history.
    const other = new Y.Doc();
    Y.applyUpdate(other, Y.encodeStateAsUpdate(doc));
    expect(undoAiRun(other, listAiRuns(other)[0]!)).toBe(true);
    expect(listObjects(other).filter((o) => o.type === 'frame')).toHaveLength(0);
    ids.forEach((id, i) => {
      expect(getObject(other, id)).toMatchObject({ x: i * 200, y: 0 });
      expect(getObject(other, id)?.parentId).toBeUndefined();
    });
  });

  it('records a diagram as all new objects with nothing moved', () => {
    const { doc, store } = boardWithThreeNotes();
    const job = {
      id: 'job-2',
      kind: 'diagram',
      status: 'done',
      result: {
        nodes: [
          { id: 'a', label: 'Start', shape: 'ellipse' },
          { id: 'b', label: 'End', shape: 'ellipse' },
        ],
        edges: [{ from: 'a', to: 'b' }],
      },
    } as unknown as AiJob;
    const touched = applyAiResult(store, job, { x: 0, y: 0 }, [], 'Bo');
    const run = listAiRuns(doc).find((r) => r.id === 'job-2')!;
    expect(run.moved).toEqual([]);
    expect(run.created.sort()).toEqual([...touched].sort());
  });

  it('records nothing when the answer added nothing', () => {
    const { doc, store } = boardWithThreeNotes();
    const job = {
      id: 'job-3',
      kind: 'critique',
      status: 'done',
      result: { comments: [] },
    } as unknown as AiJob;
    applyAiResult(store, job, { x: 0, y: 0 }, [], 'Cy');
    expect(listAiRuns(doc)).toEqual([]);
  });
});
