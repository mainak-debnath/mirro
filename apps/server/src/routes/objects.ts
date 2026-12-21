import { createObjectSchema, patchObjectSchema } from '@mirro/shared';
import type { FastifyPluginAsync, preHandlerAsyncHookHandler } from 'fastify';
import type { BoardObjectsService } from '../services/board-objects.js';

interface Deps {
  objectsService: BoardObjectsService;
  authenticate: preHandlerAsyncHookHandler;
}

interface BoardParams {
  Params: { boardId: string };
}
interface ObjectParams {
  Params: { boardId: string; objectId: string };
}

export const objectRoutes =
  ({ objectsService, authenticate }: Deps): FastifyPluginAsync =>
  async (app) => {
    app.addHook('preHandler', authenticate);

    app.get<BoardParams>('/:boardId/objects', async (request) => ({
      objects: await objectsService.list(request.user!.id, request.params.boardId),
    }));

    app.post<BoardParams>('/:boardId/objects', async (request, reply) => {
      const input = createObjectSchema.parse(request.body);
      const object = await objectsService.create(request.user!.id, request.params.boardId, input);
      return reply.status(201).send({ id: object.id });
    });

    app.patch<ObjectParams>('/:boardId/objects/:objectId', async (request) => {
      const patch = patchObjectSchema.parse(request.body);
      return objectsService.patch(
        request.user!.id,
        request.params.boardId,
        request.params.objectId,
        patch,
      );
    });

    app.delete<ObjectParams>('/:boardId/objects/:objectId', async (request, reply) => {
      await objectsService.remove(
        request.user!.id,
        request.params.boardId,
        request.params.objectId,
      );
      return reply.status(204).send();
    });
  };
