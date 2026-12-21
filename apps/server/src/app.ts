import Fastify, { type FastifyInstance } from 'fastify';
import type { Config } from './config.js';
import { healthRoutes } from './routes/health.js';

/**
 * Builds the HTTP application without starting it. Keeping construction separate
 * from listening lets tests exercise the whole app in-process via `app.inject`.
 */
export function buildApp(config: Config): FastifyInstance {
  const app = Fastify({
    logger: config.NODE_ENV === 'test' ? false : { level: 'info' },
  });

  app.register(healthRoutes, { prefix: '/api' });

  return app;
}
