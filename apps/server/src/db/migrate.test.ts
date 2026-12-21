import { afterEach, describe, expect, it } from 'vitest';
import { migrate } from './migrate.js';
import { createPgliteDb } from './pglite.js';
import type { Db } from './types.js';

let db: Db;

afterEach(async () => {
  await db.close();
});

describe('migrate', () => {
  it('applies the schema and is idempotent', async () => {
    db = await createPgliteDb();
    const first = await migrate(db);
    expect(first).toContain('001_users.sql');

    const second = await migrate(db);
    expect(second).toEqual([]);
  });

  it('enforces case-insensitive unique emails', async () => {
    db = await createPgliteDb();
    await migrate(db);
    const insert = (email: string) =>
      db.query('INSERT INTO users (email, password_hash, display_name) VALUES ($1, $2, $3)', [
        email,
        'hash',
        'Test',
      ]);

    await insert('Ada@Example.com');
    await expect(insert('ada@example.com')).rejects.toThrow();
  });
});
