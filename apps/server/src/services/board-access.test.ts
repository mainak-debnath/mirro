import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Db } from '../db/index.js';
import { migrate } from '../db/migrate.js';
import { createPgliteDb } from '../db/pglite.js';
import { AppError } from '../errors.js';
import { BoardsRepository } from '../repositories/boards.js';
import { UsersRepository } from '../repositories/users.js';
import { WorkspacesRepository } from '../repositories/workspaces.js';
import { BoardAccessService } from './board-access.js';

let db: Db;
let access: BoardAccessService;
let boards: BoardsRepository;
let workspaces: WorkspacesRepository;
let users: UsersRepository;

const newUser = (name: string) =>
  users.create({ email: `${name}@example.com`, passwordHash: 'h', displayName: name });

beforeEach(async () => {
  db = await createPgliteDb();
  await migrate(db);
  users = new UsersRepository(db);
  boards = new BoardsRepository(db);
  workspaces = new WorkspacesRepository(db);
  access = new BoardAccessService(boards, workspaces);
});

afterEach(async () => {
  await db.close();
});

describe('BoardAccessService', () => {
  it('gives strangers a 404 so board ids cannot be probed', async () => {
    const ada = await newUser('ada');
    const eve = await newUser('eve');
    const ws = await workspaces.create('Team', ada.id);
    const board = await boards.create(ws.id, 'Secret', ada.id);

    await expect(access.require(eve.id, board.id, 'board:read')).rejects.toMatchObject({
      statusCode: 404,
    });
    await expect(access.require(eve.id, 'not-a-uuid', 'board:read')).rejects.toBeInstanceOf(
      AppError,
    );
  });

  it('gives members without the needed power a 403', async () => {
    const ada = await newUser('ada');
    const vic = await newUser('vic');
    const ws = await workspaces.create('Team', ada.id);
    const board = await boards.create(ws.id, 'Retro', ada.id);
    await boards.setMemberRole(board.id, vic.id, 'viewer');

    await expect(access.require(vic.id, board.id, 'board:read')).resolves.toMatchObject({
      role: 'viewer',
    });
    await expect(access.require(vic.id, board.id, 'board:edit')).rejects.toMatchObject({
      statusCode: 403,
    });
  });

  it('inherits the workspace role, and lets an explicit board role override it', async () => {
    const ada = await newUser('ada');
    const ed = await newUser('ed');
    const ws = await workspaces.create('Team', ada.id);
    await workspaces.setMemberRole(ws.id, ed.id, 'editor');
    const board = await boards.create(ws.id, 'Retro', ada.id);

    expect((await access.require(ed.id, board.id, 'board:edit')).role).toBe('editor');

    await boards.setMemberRole(board.id, ed.id, 'viewer');
    await expect(access.require(ed.id, board.id, 'board:edit')).rejects.toMatchObject({
      statusCode: 403,
    });
  });
});
