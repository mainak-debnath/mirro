import type { FastifyPluginAsync, preHandlerAsyncHookHandler } from 'fastify';
import { z } from 'zod';
import { AppError } from '../errors.js';
import type { BoardVersionService } from '../services/board-versions.js';

interface Deps {
  versionService: BoardVersionService;
  authenticate: preHandlerAsyncHookHandler;
}

const saveSchema = z.object({ label: z.string().max(80).optional() }).default({});

export const versionRoutes =
  ({ versionService, authenticate }: Deps): FastifyPluginAsync =>
  async (app) => {
    app.addHook('preHandler', authenticate);

    app.get<{ Params: { boardId: string } }>('/:boardId/versions', async (request) => ({
      versions: await versionService.list(request.user!.id, request.params.boardId),
    }));

    app.post<{ Params: { boardId: string } }>('/:boardId/versions', async (request, reply) => {
      const { label } = saveSchema.parse(request.body ?? {});
      const saved = await versionService.save(request.user!.id, request.params.boardId, label);
      return reply.status(201).send(saved);
    });

    app.post<{ Params: { boardId: string; versionId: string } }>(
      '/:boardId/versions/:versionId/restore',
      async (request, reply) => {
        const versionId = Number(request.params.versionId);
        if (!Number.isSafeInteger(versionId)) throw AppError.notFound('Version not found');
        await versionService.restore(request.user!.id, request.params.boardId, versionId);
        return reply.status(204).send();
      },
    );
  };
