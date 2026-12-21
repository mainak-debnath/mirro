import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Db } from '../db/index.js';
import { migrate } from '../db/migrate.js';
import { createPgliteDb } from '../db/pglite.js';
import { UsersRepository } from './users.js';

let db: Db;
let users: UsersRepository;

beforeEach(async () => {
  db = await createPgliteDb();
  await migrate(db);
  users = new UsersRepository(db);
});

afterEach(async () => {
  await db.close();
});

describe('UsersRepository', () => {
  it('creates a user and finds it by id and by email in any case', async () => {
    const created = await users.create({
      email: 'Ada@Example.com',
      passwordHash: 'hash',
      displayName: 'Ada',
    });

    expect((await users.findById(created.id))?.displayName).toBe('Ada');
    expect((await users.findByEmail('ada@example.com'))?.id).toBe(created.id);
  });

  it('returns null for unknown users', async () => {
    expect(await users.findByEmail('nobody@example.com')).toBeNull();
    expect(await users.findById('00000000-0000-0000-0000-000000000000')).toBeNull();
  });
});
