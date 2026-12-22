import * as Y from 'yjs';
import type { BoardObject, CreateObjectInput, PatchObjectInput } from './objects.js';

/**
 * How a board is laid out inside its Yjs document.
 *
 *   doc
 *   └── Y.Map "objects"            id -> Y.Map of that object's fields
 *         ├── "abc" -> Y.Map { type, x, y, w, h, text, ... }
 *         └── "def" -> Y.Map { ... }
 *
 * Giving every object its own Y.Map matters: two people changing different
 * fields of the same object (one drags it, one edits its text) both keep their
 * change, because Yjs merges map entries key by key. Only two writes to the very
 * same field of the same object compete, and then Yjs picks one winner
 * deterministically so every replica ends up identical.
 *
 * The server's REST endpoints, the AI worker's results and the browser canvas all
 * go through these helpers, so there is exactly one definition of the layout.
 */
export const OBJECTS_KEY = 'objects';

// Available in browsers and Node 22; declared here because this package has no DOM/Node typings.
declare const crypto: { randomUUID(): string };

type ObjectMap = Y.Map<unknown>;

export function getObjectsMap(doc: Y.Doc): Y.Map<ObjectMap> {
  return doc.getMap<ObjectMap>(OBJECTS_KEY);
}

function toPlain(id: string, map: ObjectMap): BoardObject {
  return { ...(map.toJSON() as Omit<BoardObject, 'id'>), id };
}

export function listObjects(doc: Y.Doc): BoardObject[] {
  const result: BoardObject[] = [];
  getObjectsMap(doc).forEach((map, id) => result.push(toPlain(id, map)));
  return result;
}

export function getObject(doc: Y.Doc, id: string): BoardObject | null {
  const map = getObjectsMap(doc).get(id);
  return map ? toPlain(id, map) : null;
}

/** Adds an object in one transaction. `origin` tags it for undo tracking. */
export function createObject(
  doc: Y.Doc,
  input: CreateObjectInput,
  options: { id?: string; origin?: unknown } = {},
): BoardObject {
  const id = options.id ?? crypto.randomUUID();
  doc.transact(() => {
    const map: ObjectMap = new Y.Map();
    for (const [key, value] of Object.entries(input)) {
      if (value !== undefined) map.set(key, value);
    }
    getObjectsMap(doc).set(id, map);
  }, options.origin);
  return getObject(doc, id)!;
}

/**
 * Changes some fields of an object. Returns false if the object no longer exists
 * (for example someone deleted it first); the patch is then simply dropped.
 */
export function patchObject(
  doc: Y.Doc,
  id: string,
  patch: PatchObjectInput,
  origin?: unknown,
): boolean {
  const map = getObjectsMap(doc).get(id);
  if (!map) return false;
  doc.transact(() => {
    for (const [key, value] of Object.entries(patch)) {
      if (value !== undefined) map.set(key, value);
    }
  }, origin);
  return true;
}

export function deleteObject(doc: Y.Doc, id: string, origin?: unknown): boolean {
  const objects = getObjectsMap(doc);
  if (!objects.has(id)) return false;
  doc.transact(() => objects.delete(id), origin);
  return true;
}

/**
 * Makes the document's objects match `target` exactly, as a single transaction.
 * Used to restore an older version: objects that did not exist then are removed,
 * missing ones come back, and changed fields are set back field by field.
 *
 * Because this is an ordinary edit (not a replacement of the whole document), it
 * merges with whatever people are doing right now and is sent to every open canvas.
 */
export function replaceObjects(doc: Y.Doc, target: BoardObject[], origin?: unknown): void {
  const objects = getObjectsMap(doc);
  const wanted = new Map(target.map((o) => [o.id, o]));

  doc.transact(() => {
    for (const id of [...objects.keys()]) {
      if (!wanted.has(id)) objects.delete(id);
    }
    for (const [id, object] of wanted) {
      let map = objects.get(id);
      if (!map) {
        map = new Y.Map();
        objects.set(id, map);
      }
      const fields = object as unknown as Record<string, unknown>;
      for (const key of [...map.keys()]) {
        if (key !== 'id' && fields[key] === undefined) map.delete(key);
      }
      for (const [key, value] of Object.entries(fields)) {
        if (key !== 'id' && value !== undefined && map.get(key) !== value) map.set(key, value);
      }
    }
  }, origin);
}
