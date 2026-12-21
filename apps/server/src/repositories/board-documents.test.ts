import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Db } from '../db/index.js';
import { migrate } from '../db/migrate.js';
import { createPgliteDb } from '../db/pglite.js';
import { BoardDocumentsRepository } from './board-documents.js';
import { BoardsRepository } from './boards.js';
import { UsersRepository } from './users.js';
import { WorkspacesRepository } from './workspaces.js';

let db: Db;
let docs: BoardDocumentsRepository;
let boardId: string;

beforeEach(async () => {
  db = await createPgliteDb();
  await migrate(db);
  const user = await new UsersRepository(db).create({
    email: 'a@example.com',
    passwordHash: 'h',
    displayName: 'A',
  });
  const ws = await new WorkspacesRepository(db).create('W', user.id);
  boardId = (await new BoardsRepository(db).create(ws.id, 'B', user.id)).id;
  docs = new BoardDocumentsRepository(db);
});

afterEach(async () => {
  await db.close();
});

describe('BoardDocumentsRepository', () => {
  it('returns an empty board when nothing is stored', async () => {
    expect(await docs.load(boardId)).toEqual({
      snapshot: null,
      updates: [],
      snapshotUpToId: 0,
      lastUpdateId: 0,
    });
  });

  it('stores updates in order and returns them byte for byte', async () => {
    await docs.appendUpdate(boardId, new Uint8Array([1, 2, 3]));
    const id = await docs.appendUpdate(boardId, new Uint8Array([4, 5]));

    const stored = await docs.load(boardId);
    expect(stored.updates).toEqual([new Uint8Array([1, 2, 3]), new Uint8Array([4, 5])]);
    expect(stored.lastUpdateId).toBe(id);
  });

  it('replaces folded updates with a snapshot but keeps newer ones', async () => {
    await docs.appendUpdate(boardId, new Uint8Array([1]));
    const second = await docs.appendUpdate(boardId, new Uint8Array([2]));
    await docs.appendUpdate(boardId, new Uint8Array([3]));

    await docs.saveSnapshot(boardId, new Uint8Array([9, 9]), second);

    const stored = await docs.load(boardId);
    expect(stored.snapshot).toEqual(new Uint8Array([9, 9]));
    expect(stored.updates).toEqual([new Uint8Array([3])]);
    expect(stored.snapshotUpToId).toBe(second);
  });
});
