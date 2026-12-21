import type { FastifyPluginAsync } from 'fastify';
import type { TokenService } from '../auth/tokens.js';
import { Connection } from '../realtime/connection.js';
import type { RoomManager } from '../realtime/room-manager.js';
import type { UsersRepository } from '../repositories/users.js';
import type { BoardAccessService } from '../services/board-access.js';

/** WebSocket close codes (4000-4999 are free for applications). */
const CLOSE_UNAUTHORIZED = 4401;
const CLOSE_NOT_FOUND = 4404;

/** How often an open socket re-checks that the user still has access. */
const RECHECK_MS = 15_000;

interface Deps {
  rooms: RoomManager;
  tokens: TokenService;
  users: UsersRepository;
  access: BoardAccessService;
}

/**
 * `GET /ws/:boardId?token=<access token>` upgrades to the realtime socket.
 *
 * Browsers cannot set an Authorization header on a WebSocket, so the token travels
 * in the query string. It is the same short-lived signed token used for REST.
 */
export const realtimeRoutes =
  ({ rooms, tokens, users, access }: Deps): FastifyPluginAsync =>
  async (app) => {
    app.get<{ Params: { boardId: string }; Querystring: { token?: string } }>(
      '/ws/:boardId',
      { websocket: true },
      (socket, request) => {
        const { boardId } = request.params;

        // Messages can arrive while we are still checking access, so listeners are
        // attached immediately and processed in order once setup finishes.
        let connection: Connection | null = null;
        let recheck: NodeJS.Timeout | null = null;
        const pending: Uint8Array[] = [];
        socket.on('message', (data: Buffer) => {
          const bytes = new Uint8Array(data);
          if (connection) connection.handleMessage(bytes);
          else pending.push(bytes);
        });
        socket.on('close', () => {
          if (recheck) clearInterval(recheck);
          connection?.dispose();
          void rooms.release(boardId);
        });

        void (async () => {
          const userId = request.query.token ? await tokens.verify(request.query.token) : null;
          const user = userId ? await users.findById(userId) : null;
          if (!user) return socket.close(CLOSE_UNAUTHORIZED, 'unauthorized');

          const granted = await access.require(user.id, boardId, 'board:read').catch(() => null);
          if (!granted) return socket.close(CLOSE_NOT_FOUND, 'board not found');
          if (socket.readyState !== socket.OPEN) return;

          const room = await rooms.get(boardId);
          if (socket.readyState !== socket.OPEN) return void rooms.release(boardId);

          connection = new Connection(socket, room, granted.role);
          for (const message of pending.splice(0)) connection.handleMessage(message);

          // Pick up role changes, and drop the socket if access was revoked.
          recheck = setInterval(() => {
            void access
              .require(user.id, boardId, 'board:read')
              .then(({ role }) => connection?.setRole(role))
              .catch(() => socket.close(CLOSE_NOT_FOUND, 'access revoked'));
          }, RECHECK_MS);
          recheck.unref();
        })().catch((error) => {
          request.log.error(error);
          socket.close(1011, 'server error');
        });
      },
    );
  };
