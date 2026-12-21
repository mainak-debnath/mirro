import { describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import { createObject, deleteObject, getObject, listObjects, patchObject } from './board-doc.js';

const sticky = { type: 'sticky', x: 0, y: 0, w: 100, h: 100, text: 'hi' } as const;

/** Exchanges every update between two docs, as the sync server would. */
function sync(a: Y.Doc, b: Y.Doc) {
  Y.applyUpdate(b, Y.encodeStateAsUpdate(a));
  Y.applyUpdate(a, Y.encodeStateAsUpdate(b));
}

describe('board document helpers', () => {
  it('creates, reads, patches and deletes objects', () => {
    const doc = new Y.Doc();
    const created = createObject(doc, sticky);
    expect(getObject(doc, created.id)).toMatchObject({ type: 'sticky', text: 'hi' });

    patchObject(doc, created.id, { x: 50, text: 'changed' });
    expect(getObject(doc, created.id)).toMatchObject({ x: 50, text: 'changed', y: 0 });

    expect(deleteObject(doc, created.id)).toBe(true);
    expect(listObjects(doc)).toEqual([]);
  });

  it('ignores a patch for an object that no longer exists', () => {
    expect(patchObject(new Y.Doc(), 'missing', { x: 1 })).toBe(false);
  });

  it('keeps both edits when two people change different fields of one object', () => {
    const a = new Y.Doc();
    const { id } = createObject(a, sticky);
    const b = new Y.Doc();
    sync(a, b);

    patchObject(a, id, { x: 200 }); // Alice drags it
    patchObject(b, id, { text: 'edited' }); // Bob edits its text, at the same time
    sync(a, b);

    expect(getObject(a, id)).toMatchObject({ x: 200, text: 'edited' });
    expect(getObject(b, id)).toEqual(getObject(a, id));
  });

  it('converges on one winner when two people change the same field', () => {
    const a = new Y.Doc();
    const { id } = createObject(a, sticky);
    const b = new Y.Doc();
    sync(a, b);

    patchObject(a, id, { x: 111 });
    patchObject(b, id, { x: 222 });
    sync(a, b);

    expect(getObject(a, id)?.x).toBe(getObject(b, id)?.x);
  });

  it('lets a delete win over a concurrent edit', () => {
    const a = new Y.Doc();
    const { id } = createObject(a, sticky);
    const b = new Y.Doc();
    sync(a, b);

    deleteObject(a, id);
    patchObject(b, id, { text: 'too late' });
    sync(a, b);

    expect(getObject(a, id)).toBeNull();
    expect(getObject(b, id)).toBeNull();
  });

  it('merges objects created concurrently by different people', () => {
    const a = new Y.Doc();
    const b = new Y.Doc();
    createObject(a, sticky);
    createObject(b, sticky);
    sync(a, b);
    expect(listObjects(a)).toHaveLength(2);
    expect(listObjects(b)).toHaveLength(2);
  });
});
