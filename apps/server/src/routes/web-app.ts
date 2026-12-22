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

    await app.register(fastifyStatic, {
      root: webRoot,
      wildcard: false,
      setHeaders: (reply, filePath) => {
        // The page must always be re-checked: a new deploy changes the names of the script
        // files it points at. Those scripts carry a content hash, so they can be kept forever.
        const isPage = path.basename(filePath) === 'index.html';
        reply.header('cache-control', isPage ? 'no-cache' : 'public, max-age=31536000, immutable');
      },
    });

    app.setNotFoundHandler((request, reply) => {
      const url = request.url.split('?')[0]!;
      const isApi = url.startsWith('/api/') || url.startsWith('/ws/');
      // A request for a file that does not exist (/main-OLD.js) is a real 404, not the app page.
      const wantsFile = path.extname(url) !== '';
      if (request.method !== 'GET' || isApi || wantsFile) {
        return reply.code(404).send({ error: { code: 'not_found', message: 'Route not found' } });
      }
      return reply.sendFile('index.html');
    });
  };
}
