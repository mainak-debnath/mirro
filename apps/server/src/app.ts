import Fastify, { type FastifyInstance } from 'fastify';
import type { Config } from './config.js';
import type { Db } from './db/index.js';
import { healthRoutes } from './routes/health.js';

export interface AppDeps {
  config: Config;
  db: Db;
}

/**
 * Builds the HTTP application without starting it. Keeping construction separate
 * from listening lets tests exercise the whole app in-process via `app.inject`.
 * Dependencies are passed in rather than imported, so tests can supply their own.
 */
export function buildApp({ config, db }: AppDeps): FastifyInstance {
  const app = Fastify({
    logger: config.NODE_ENV === 'test' ? false : { level: 'info' },
  });

  app.addHook('onClose', async () => {
    await db.close();
  });

  app.register(healthRoutes, { prefix: '/api' });

  return app;
}
