import type { FastifyInstance } from 'fastify';
import { buildApp } from '../app.js';
import { loadConfig } from '../config.js';
import { migrate } from '../db/migrate.js';
import { createPgliteDb } from '../db/pglite.js';

/** Boots the whole app against a fresh in-memory database, for integration tests. */
export async function createTestApp(env: NodeJS.ProcessEnv = {}): Promise<FastifyInstance> {
  const db = await createPgliteDb();
  await migrate(db);
  const config = loadConfig({ NODE_ENV: 'test', ...env });
  return buildApp({ config, db });
}
