import { afterEach, describe, expect, it } from 'vitest';
import { createPgliteDb } from './pglite.js';
import type { Db } from './types.js';

let db: Db;

afterEach(async () => {
  await db.close();
});

describe('pglite driver', () => {
  it('runs parameterised queries', async () => {
    db = await createPgliteDb();
    const rows = await db.query<{ sum: number }>('SELECT $1::int + $2::int AS sum', [2, 3]);
    expect(rows[0]?.sum).toBe(5);
  });

  it('commits a transaction on success', async () => {
    db = await createPgliteDb();
    await db.exec('CREATE TABLE t (n int)');
    await db.transaction(async (tx) => {
      await tx.query('INSERT INTO t VALUES ($1)', [1]);
    });
    const rows = await db.query('SELECT * FROM t');
    expect(rows).toHaveLength(1);
  });

  it('rolls a transaction back when the callback throws', async () => {
    db = await createPgliteDb();
    await db.exec('CREATE TABLE t (n int)');
    await expect(
      db.transaction(async (tx) => {
        await tx.query('INSERT INTO t VALUES ($1)', [1]);
        throw new Error('boom');
      }),
    ).rejects.toThrow('boom');
    expect(await db.query('SELECT * FROM t')).toHaveLength(0);
  });
});
