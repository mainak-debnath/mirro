import path from 'node:path';
import websocket from '@fastify/websocket';
import Fastify, { type FastifyInstance } from 'fastify';
import { RoomManager, type RoomManagerOptions } from './realtime/room-manager.js';
import { BoardDocumentsRepository } from './repositories/board-documents.js';
import { realtimeRoutes } from './routes/realtime.js';
import { createAuthenticate } from './auth/authenticate.js';
import { createTokenService } from './auth/tokens.js';
import type { Config } from './config.js';
import type { Db } from './db/index.js';
import { registerErrorHandler } from './errors.js';
import { loggerOptions } from './log-redaction.js';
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
import { BoardObjectsService } from './services/board-objects.js';
import { EvalSessionService } from './services/eval-session.js';
import { evalRoutes } from './routes/eval.js';
import { objectRoutes } from './routes/objects.js';
import { webAppRoutes } from './routes/web-app.js';
import { BoardVersionService } from './services/board-versions.js';
import { BoardVersionsRepository } from './repositories/board-versions.js';
import { versionRoutes } from './routes/versions.js';
import { CommentsRepository } from './repositories/comments.js';
import { commentRoutes, notificationRoutes } from './routes/comments.js';
import { CommentService } from './services/comments.js';
import { AiJobsRepository } from './repositories/ai-jobs.js';
import { voiceRoutes } from './routes/voice.js';
import { VoiceService } from './services/voice.js';
import { aiRoutes, aiWorkerRoutes } from './routes/ai.js';
import { AiService } from './services/ai.js';
import { WorkspaceService } from './services/workspaces.js';

export interface AppDeps {
  config: Config;
  db: Db;
  /** Tuning for live rooms; tests shorten these. */
  roomOptions?: RoomManagerOptions;
  /** Replaces the global `fetch` for outgoing calls (tests use a fake). */
  fetchImpl?: typeof fetch;
}

/**
 * Builds the HTTP application without starting it. Keeping construction separate
 * from listening lets tests exercise the whole app in-process via `app.inject`.
 * Dependencies are passed in rather than imported, so tests can supply their own.
 *
 * This function is also the composition root: the one place that creates
 * repositories and services and hands each its dependencies.
 */
export function buildApp({ config, db, roomOptions, fetchImpl }: AppDeps): FastifyInstance {
  const app = Fastify({
    logger: config.NODE_ENV === 'test' ? false : loggerOptions,
  });
  registerErrorHandler(app);
  app.decorateRequest('user', null);

  // The version service is created further down; compaction only runs once requests arrive.
  const rooms = new RoomManager(new BoardDocumentsRepository(db), {
    ...roomOptions,
    onCompact: (boardId, state): Promise<void> =>
      versionService.recordState(boardId, 'Auto-saved', state),
  });

  // Live rooms must be saved before the database goes away, so one hook does both in order.
  app.addHook('onClose', async () => {
    await rooms.shutdown();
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

  app.register(websocket, {
    options: {
      maxPayload: 16 * 1024 * 1024,
      // A big board is hundreds of kilobytes of repetitive data and shrinks a lot. Small messages
      // (cursors, single edits) are below the threshold and are sent as they are.
      perMessageDeflate: {
        threshold: 1024,
        zlibDeflateOptions: { level: 3 },
        serverNoContextTakeover: true,
        clientNoContextTakeover: true,
      },
    },
  });
  app.register(realtimeRoutes({ rooms, tokens, users, access }));

  app.register(healthRoutes, { prefix: '/api' });
  app.register(authRoutes({ authService, authenticate }), { prefix: '/api/auth' });
  app.register(workspaceRoutes({ workspaceService, authenticate }), {
    prefix: '/api/workspaces',
  });
  app.register(boardRoutes({ boardService, authenticate }), { prefix: '/api/boards' });
  app.register(shareLinkRoutes({ shareLinkService, authenticate }), { prefix: '/api' });

  const versionService = new BoardVersionService(new BoardVersionsRepository(db), rooms, access);
  app.register(versionRoutes({ versionService, authenticate }), { prefix: '/api/boards' });

  const commentsRepository = new CommentsRepository(db);
  const commentService = new CommentService(commentsRepository, boards, access);
  app.register(commentRoutes({ commentService, authenticate }), { prefix: '/api/boards' });
  app.register(notificationRoutes({ commentService, authenticate }), {
    prefix: '/api/notifications',
  });

  const aiService = new AiService(
    new AiJobsRepository(db),
    rooms,
    access,
    versionService,
    commentsRepository,
  );
  app.register(aiRoutes({ aiService, authenticate }), { prefix: '/api/boards' });
  app.register(aiWorkerRoutes({ aiService, workerSecret: config.WORKER_SECRET }), {
    prefix: '/api/internal/ai',
  });

  const voiceService = new VoiceService(access, config.ASSEMBLYAI_API_KEY, fetchImpl ?? fetch);
  app.register(voiceRoutes({ voiceService, authenticate }), { prefix: '/api/boards' });

  const objectsService = new BoardObjectsService(rooms, access);
  app.register(objectRoutes({ objectsService, authenticate }), { prefix: '/api/boards' });

  if (config.EVAL_MODE) {
    const evalSessions = new EvalSessionService(users, workspaces, boards, tokens);
    app.register(evalRoutes(evalSessions), { prefix: '/api/eval' });
  }

  // Registered last so its catch-all never shadows an API route.
  app.register(webAppRoutes(path.resolve(config.WEB_DIST)));

  return app;
}
