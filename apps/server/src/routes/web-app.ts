import { existsSync } from 'node:fs';
import path from 'node:path';
import fastifyStatic from '@fastify/static';
import type { FastifyPluginAsync } from 'fastify';

/**
 * Serves the built Angular app from the same server as the API, so the whole
 * product lives behind one URL (no CORS, one deployment).
 *
 * Angular handles its own routes in the browser (/boards/123 is not a file), so any
 * GET that is not an API or WebSocket path and matches no file returns index.html.
 */
export function webAppRoutes(webRoot: string): FastifyPluginAsync {
  return async (app) => {
    if (!existsSync(path.join(webRoot, 'index.html'))) {
      app.log.warn({ webRoot }, 'web app build not found; serving the API only');
      return;
    }

    await app.register(fastifyStatic, { root: webRoot, wildcard: false });

    app.setNotFoundHandler((request, reply) => {
      const isApi = request.url.startsWith('/api/') || request.url.startsWith('/ws/');
      if (request.method !== 'GET' || isApi) {
        return reply.code(404).send({ error: { code: 'not_found', message: 'Route not found' } });
      }
      return reply.sendFile('index.html');
    });
  };
}
