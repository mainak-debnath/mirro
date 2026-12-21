import { createBoardSchema, setMemberRoleSchema } from '@mirro/shared';
import type { FastifyPluginAsync, preHandlerAsyncHookHandler } from 'fastify';
import type { BoardService } from '../services/boards.js';

interface Deps {
  boardService: BoardService;
  authenticate: preHandlerAsyncHookHandler;
}

interface BoardParams {
  Params: { boardId: string };
}

export const boardRoutes =
  ({ boardService, authenticate }: Deps): FastifyPluginAsync =>
  async (app) => {
    app.addHook('preHandler', authenticate);

    app.get('/', async (request) => ({ boards: await boardService.listForUser(request.user!.id) }));

    app.get<BoardParams>('/:boardId', async (request) => {
      const { board, role } = await boardService.get(request.user!.id, request.params.boardId);
      return { board, role };
    });

    app.patch<BoardParams>('/:boardId', async (request) => {
      const { title } = createBoardSchema.parse(request.body);
      return { board: await boardService.rename(request.user!.id, request.params.boardId, title) };
    });

    app.delete<BoardParams>('/:boardId', async (request, reply) => {
      await boardService.delete(request.user!.id, request.params.boardId);
      return reply.status(204).send();
    });

    app.get<BoardParams>('/:boardId/members', async (request) => ({
      members: await boardService.listMembers(request.user!.id, request.params.boardId),
    }));

    app.put<{ Params: { boardId: string; userId: string } }>(
      '/:boardId/members/:userId',
      async (request, reply) => {
        const { role } = setMemberRoleSchema.parse(request.body);
        await boardService.setMemberRole(
          request.user!.id,
          request.params.boardId,
          request.params.userId,
          role,
        );
        return reply.status(204).send();
      },
    );
  };
