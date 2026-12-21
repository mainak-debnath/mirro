import type { Config } from '../config.js';
import { createPgliteDb } from './pglite.js';
import { createPostgresDb } from './postgres.js';
import type { Db } from './types.js';

export type { Db, Queryable } from './types.js';

/**
 * Chooses the driver from configuration:
 * - DATABASE_URL set      -> real Postgres
 * - tests                 -> in-memory PGlite
 * - otherwise (local dev) -> PGlite persisted under ./.data/pglite
 */
export async function createDb(config: Config): Promise<Db> {
  if (config.DATABASE_URL) return createPostgresDb(config.DATABASE_URL);
  if (config.NODE_ENV === 'test') return createPgliteDb();
  return createPgliteDb('./.data/pglite');
}
