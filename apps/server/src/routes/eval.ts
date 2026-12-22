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
    // The endpoint takes no input, so tolerate any content type instead of rejecting a bare POST.
    app.addContentTypeParser('*', (_request, _payload, done) => done(null, undefined));

    app.post('/session', async (_request, reply) =>
      reply.status(201).send(await evalSessions.create()),
    );
  };
