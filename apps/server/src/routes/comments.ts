import type { FastifyPluginAsync, preHandlerAsyncHookHandler } from 'fastify';
import { z } from 'zod';
import type { CommentService } from '../services/comments.js';

interface Deps {
  commentService: CommentService;
  authenticate: preHandlerAsyncHookHandler;
}

const createSchema = z.object({
  objectId: z.string().max(64).nullish(),
  parentId: z.string().uuid().nullish(),
  body: z.string().max(2000),
});
const resolveSchema = z.object({ resolved: z.boolean() });

interface BoardParams {
  Params: { boardId: string };
}
interface CommentParams {
  Params: { boardId: string; commentId: string };
}

/** Routes under /api/boards: the comments of one board. */
export const commentRoutes =
  ({ commentService, authenticate }: Deps): FastifyPluginAsync =>
  async (app) => {
    app.addHook('preHandler', authenticate);

    app.get<BoardParams>('/:boardId/comments', async (request) => ({
      comments: await commentService.list(request.user!.id, request.params.boardId),
    }));

    app.post<BoardParams>('/:boardId/comments', async (request, reply) => {
      const input = createSchema.parse(request.body);
      const comment = await commentService.add(request.user!.id, request.params.boardId, input);
      return reply.status(201).send({ comment });
    });

    app.patch<CommentParams>('/:boardId/comments/:commentId', async (request, reply) => {
      const { resolved } = resolveSchema.parse(request.body);
      await commentService.setResolved(
        request.user!.id,
        request.params.boardId,
        request.params.commentId,
        resolved,
      );
      return reply.status(204).send();
    });

    app.delete<CommentParams>('/:boardId/comments/:commentId', async (request, reply) => {
      await commentService.remove(
        request.user!.id,
        request.params.boardId,
        request.params.commentId,
      );
      return reply.status(204).send();
    });
  };

/** Routes under /api/notifications: the signed-in user's own notifications. */
export const notificationRoutes =
  ({ commentService, authenticate }: Deps): FastifyPluginAsync =>
  async (app) => {
    app.addHook('preHandler', authenticate);

    app.get('/', async (request) => commentService.notifications(request.user!.id));

    app.post('/read', async (request, reply) => {
      await commentService.markAllRead(request.user!.id);
      return reply.status(204).send();
    });
  };
