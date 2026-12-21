import { PGlite } from '@electric-sql/pglite';
import type { Db, Queryable } from './types.js';

type PgliteQueryable = Pick<PGlite, 'query' | 'exec'>;

function wrap(target: PgliteQueryable): Queryable {
  return {
    async query<T extends object>(sql: string, params: readonly unknown[] = []) {
      const result = await target.query<T>(sql, [...params]);
      return result.rows;
    },
    async exec(sql: string) {
      await target.exec(sql);
    },
  };
}

/** Embedded Postgres. Pass a directory to persist data, or nothing to stay in memory. */
export async function createPgliteDb(dataDir?: string): Promise<Db> {
  const pglite = new PGlite(dataDir);
  await pglite.waitReady;

  return {
    ...wrap(pglite),
    transaction: (fn) => pglite.transaction((tx) => fn(wrap(tx))),
    close: () => pglite.close(),
  };
}
