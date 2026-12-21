import Fastify, { type FastifyInstance } from 'fastify';
import { createAuthenticate } from './auth/authenticate.js';
import { createTokenService } from './auth/tokens.js';
import type { Config } from './config.js';
import type { Db } from './db/index.js';
import { registerErrorHandler } from './errors.js';
import { BoardsRepository } from './repositories/boards.js';
import { ShareLinksRepository } from './repositories/share-links.js';
import { UsersRepository } from './repositories/users.js';
import { WorkspacesRepository } from './repositories/workspaces.js';
import { authRoutes } from './routes/auth.js';
import { boardRoutes } from './routes/boards.js';
import { healthRoutes } from './routes/health.js';
import { shareLinkRoutes } from './routes/share-links.js';
import { workspaceRoutes } from './routes/workspaces.js';
import { AuthService } from './services/auth.js';
import { BoardAccessService } from './services/board-access.js';
import { BoardService } from './services/boards.js';
import { ShareLinkService } from './services/share-links.js';
import { WorkspaceService } from './services/workspaces.js';

export interface AppDeps {
  config: Config;
  db: Db;
}

/**
 * Builds the HTTP application without starting it. Keeping construction separate
 * from listening lets tests exercise the whole app in-process via `app.inject`.
 * Dependencies are passed in rather than imported, so tests can supply their own.
 *
 * This function is also the composition root: the one place that creates
 * repositories and services and hands each its dependencies.
 */
export function buildApp({ config, db }: AppDeps): FastifyInstance {
  const app = Fastify({
    logger: config.NODE_ENV === 'test' ? false : { level: 'info' },
  });
  registerErrorHandler(app);
  app.decorateRequest('user', null);

  app.addHook('onClose', async () => {
    await db.close();
  });

  const users = new UsersRepository(db);
  const tokens = createTokenService(config.JWT_SECRET);
  const authenticate = createAuthenticate(users, tokens);
  const authService = new AuthService(users, tokens);

  const workspaces = new WorkspacesRepository(db);
  const boards = new BoardsRepository(db);
  const access = new BoardAccessService(boards, workspaces);
  const workspaceService = new WorkspaceService(workspaces, boards);
  const boardService = new BoardService(boards, users, access);
  const shareLinkService = new ShareLinkService(new ShareLinksRepository(db), boards, access);

  app.register(healthRoutes, { prefix: '/api' });
  app.register(authRoutes({ authService, authenticate }), { prefix: '/api/auth' });
  app.register(workspaceRoutes({ workspaceService, authenticate }), {
    prefix: '/api/workspaces',
  });
  app.register(boardRoutes({ boardService, authenticate }), { prefix: '/api/boards' });
  app.register(shareLinkRoutes({ shareLinkService, authenticate }), { prefix: '/api' });

  return app;
}
