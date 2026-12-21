import type { FastifyPluginAsync } from 'fastify';
import type { EvalSessionService } from '../services/eval-session.js';

/**
 * Test hook used by the automated evaluation: `POST /api/eval/session`.
 * It creates accounts without a login, so it is only registered when the
 * deployment sets EVAL_MODE=true.
 */
export const evalRoutes =
  (evalSessions: EvalSessionService): FastifyPluginAsync =>
  async (app) => {
    app.post('/session', async (_request, reply) =>
      reply.status(201).send(await evalSessions.create()),
    );
  };
