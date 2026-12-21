import { createBoardSchema, createWorkspaceSchema } from '@mirro/shared';
import type { FastifyPluginAsync, preHandlerAsyncHookHandler } from 'fastify';
import type { WorkspaceService } from '../services/workspaces.js';

interface Deps {
  workspaceService: WorkspaceService;
  authenticate: preHandlerAsyncHookHandler;
}

interface WorkspaceParams {
  Params: { workspaceId: string };
}

export const workspaceRoutes =
  ({ workspaceService, authenticate }: Deps): FastifyPluginAsync =>
  async (app) => {
    app.addHook('preHandler', authenticate);

    app.post('/', async (request, reply) => {
      const { name } = createWorkspaceSchema.parse(request.body);
      const workspace = await workspaceService.create(request.user!.id, name);
      return reply.status(201).send({ workspace });
    });

    app.get('/', async (request) => ({
      workspaces: await workspaceService.list(request.user!.id),
    }));

    app.get<WorkspaceParams>('/:workspaceId/boards', async (request) => ({
      boards: await workspaceService.listBoards(request.user!.id, request.params.workspaceId),
    }));

    app.post<WorkspaceParams>('/:workspaceId/boards', async (request, reply) => {
      const { title } = createBoardSchema.parse(request.body);
      const board = await workspaceService.createBoard(
        request.user!.id,
        request.params.workspaceId,
        title,
      );
      return reply.status(201).send({ board });
    });
  };
