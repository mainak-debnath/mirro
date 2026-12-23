import { createObject, listObjects, patchObject } from '@mirro/shared';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Db } from '../db/index.js';
import { migrate } from '../db/migrate.js';
import { createPgliteDb } from '../db/pglite.js';
import { BoardDocumentsRepository } from '../repositories/board-documents.js';
import { BoardsRepository } from '../repositories/boards.js';
import { UsersRepository } from '../repositories/users.js';
import { WorkspacesRepository } from '../repositories/workspaces.js';
import { RoomManager } from './room-manager.js';

let db: Db;
let repo: BoardDocumentsRepository;
let boardId: string;

const sticky = { type: 'sticky', x: 0, y: 0, w: 100, h: 100, text: '' } as const;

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
  repo = new BoardDocumentsRepository(db);
});

afterEach(async () => {
  await db.close();
});

describe('RoomManager', () => {
  it('returns the same live room for the same board', async () => {
    const manager = new RoomManager(repo);
    expect(await manager.get(boardId)).toBe(await manager.get(boardId));
    await manager.shutdown();
  });

  it('persists edits so a fresh manager (a restarted server) sees them', async () => {
    const first = new RoomManager(repo);
    const room = await first.get(boardId);
    const { id } = createObject(room.doc, { ...sticky, text: 'kept' });
    patchObject(room.doc, id, { x: 42 });
    await room.flush();

    const second = new RoomManager(repo);
    const reloaded = await second.get(boardId);
    expect(listObjects(reloaded.doc)).toEqual([
      expect.objectContaining({ id, text: 'kept', x: 42 }),
    ]);
    await first.shutdown();
    await second.shutdown();
  });

  it('compacts the update log into a snapshot without losing data', async () => {
    const manager = new RoomManager(repo, { compactEvery: 5 });
    const room = await manager.get(boardId);
    for (let i = 0; i < 12; i++) createObject(room.doc, { ...sticky, text: `n${i}` });
    await room.flush();

    const stored = await repo.load(boardId);
    expect(stored.snapshot).not.toBeNull();
    // 12 edits with a snapshot every 5: only the 2 newest remain in the log.
    expect(stored.updates.length).toBeLessThan(5);

    const reloaded = await new RoomManager(repo).get(boardId);
    expect(listObjects(reloaded.doc)).toHaveLength(12);
    await manager.shutdown();
  });

  it('drops an idle room after compacting it', async () => {
    const manager = new RoomManager(repo, { idleMs: 10 });
    const room = await manager.get(boardId);
    createObject(room.doc, sticky);
    await manager.release(boardId);
    await new Promise((resolve) => setTimeout(resolve, 80));

    expect((await repo.load(boardId)).snapshot).not.toBeNull();
    expect(await manager.get(boardId)).not.toBe(room);
    await manager.shutdown();
  });

  it('keeps a recently used idle room warm, so reopening the board skips the database', async () => {
    const manager = new RoomManager(repo, { idleMs: 60_000 });
    const room = await manager.get(boardId);
    await manager.release(boardId);
    expect(await manager.get(boardId)).toBe(room);
    await manager.shutdown();
  });

  it('keeps only a limited number of idle rooms, dropping the longest idle first', async () => {
    const owner = await new UsersRepository(db).create({
      email: 'b@example.com',
      passwordHash: 'h',
      displayName: 'B',
    });
    const ws = await new WorkspacesRepository(db).create('W2', owner.id);
    const boards = new BoardsRepository(db);
    const second = (await boards.create(ws.id, 'B2', owner.id)).id;
    const third = (await boards.create(ws.id, 'B3', owner.id)).id;

    const manager = new RoomManager(repo, { idleMs: 60_000, maxIdleRooms: 2 });
    const first = await manager.get(boardId);
    await manager.release(boardId);
    const secondRoom = await manager.get(second);
    await manager.release(second);
    const thirdRoom = await manager.get(third);
    await manager.release(third); // a third idle room: the first one has been idle longest
    await new Promise((resolve) => setTimeout(resolve, 20));

    expect(await manager.get(second)).toBe(secondRoom);
    expect(await manager.get(third)).toBe(thirdRoom);
    expect(await manager.get(boardId)).not.toBe(first);
    await manager.shutdown();
  });
});
