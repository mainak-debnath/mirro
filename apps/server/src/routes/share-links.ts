import { createShareLinkSchema } from '@mirro/shared';
import type { FastifyPluginAsync, preHandlerAsyncHookHandler } from 'fastify';
import type { ShareLinkService } from '../services/share-links.js';

interface Deps {
  shareLinkService: ShareLinkService;
  authenticate: preHandlerAsyncHookHandler;
}

export const shareLinkRoutes =
  ({ shareLinkService, authenticate }: Deps): FastifyPluginAsync =>
  async (app) => {
    app.addHook('preHandler', authenticate);

    app.post<{ Params: { boardId: string } }>(
      '/boards/:boardId/share-links',
      async (request, reply) => {
        const { role } = createShareLinkSchema.parse(request.body);
        const link = await shareLinkService.create(request.user!.id, request.params.boardId, role);
        return reply.status(201).send({ link });
      },
    );

    app.get<{ Params: { boardId: string } }>('/boards/:boardId/share-links', async (request) => ({
      links: await shareLinkService.list(request.user!.id, request.params.boardId),
    }));

    app.delete<{ Params: { boardId: string; token: string } }>(
      '/boards/:boardId/share-links/:token',
      async (request, reply) => {
        await shareLinkService.revoke(
          request.user!.id,
          request.params.boardId,
          request.params.token,
        );
        return reply.status(204).send();
      },
    );

    app.post<{ Params: { token: string } }>('/share/:token/join', async (request) =>
      shareLinkService.join(request.user!.id, request.params.token),
    );
  };
