import type { FastifyPluginAsync } from 'fastify';

/** Liveness probe used by the deploy platform and by tests. */
export const healthRoutes: FastifyPluginAsync = async (app) => {
  app.get('/health', async () => ({ status: 'ok' }));
};
