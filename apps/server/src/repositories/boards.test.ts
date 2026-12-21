import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Db } from '../db/index.js';
import { migrate } from '../db/migrate.js';
import { createPgliteDb } from '../db/pglite.js';
import { BoardsRepository } from './boards.js';
import { UsersRepository } from './users.js';
import { WorkspacesRepository } from './workspaces.js';

let db: Db;
let users: UsersRepository;
let workspaces: WorkspacesRepository;
let boards: BoardsRepository;

const newUser = (name: string) =>
  users.create({ email: `${name}@example.com`, passwordHash: 'h', displayName: name });

beforeEach(async () => {
  db = await createPgliteDb();
  await migrate(db);
  users = new UsersRepository(db);
  workspaces = new WorkspacesRepository(db);
  boards = new BoardsRepository(db);
});

afterEach(async () => {
  await db.close();
});

describe('WorkspacesRepository', () => {
  it('makes the creator the owner and lists the workspace for them only', async () => {
    const ada = await newUser('ada');
    const bob = await newUser('bob');
    const ws = await workspaces.create('Team', ada.id);

    expect(await workspaces.getMemberRole(ws.id, ada.id)).toBe('owner');
    expect(await workspaces.getMemberRole(ws.id, bob.id)).toBeNull();
    expect(await workspaces.listForUser(ada.id)).toHaveLength(1);
    expect(await workspaces.listForUser(bob.id)).toHaveLength(0);
  });

  it('updates a member role instead of duplicating the row', async () => {
    const ada = await newUser('ada');
    const bob = await newUser('bob');
    const ws = await workspaces.create('Team', ada.id);

    await workspaces.setMemberRole(ws.id, bob.id, 'viewer');
    await workspaces.setMemberRole(ws.id, bob.id, 'editor');
    expect(await workspaces.getMemberRole(ws.id, bob.id)).toBe('editor');
  });
});

describe('BoardsRepository', () => {
  it('creates a board owned by its creator and lists its members', async () => {
    const ada = await newUser('ada');
    const ws = await workspaces.create('Team', ada.id);
    const board = await boards.create(ws.id, 'Retro', ada.id);

    expect(await boards.getMemberRole(board.id, ada.id)).toBe('owner');
    const members = await boards.listMembers(board.id);
    expect(members).toEqual([
      { userId: ada.id, displayName: 'ada', email: 'ada@example.com', role: 'owner' },
    ]);
  });

  it('renames and deletes boards', async () => {
    const ada = await newUser('ada');
    const ws = await workspaces.create('Team', ada.id);
    const board = await boards.create(ws.id, 'Old', ada.id);

    await boards.rename(board.id, 'New');
    expect((await boards.findById(board.id))?.title).toBe('New');

    await boards.delete(board.id);
    expect(await boards.findById(board.id)).toBeNull();
    expect(await boards.listByWorkspace(ws.id)).toHaveLength(0);
  });
});
