import { createAiJobSchema } from '@mirro/shared';
import { timingSafeEqual } from 'node:crypto';
import type { FastifyPluginAsync, preHandlerAsyncHookHandler } from 'fastify';
import { z } from 'zod';
import { AppError } from '../errors.js';
import type { AiService } from '../services/ai.js';

interface Deps {
  aiService: AiService;
  authenticate: preHandlerAsyncHookHandler;
}

/** Routes under /api/boards: a signed-in user asks for AI help and follows its progress. */
export const aiRoutes =
  ({ aiService, authenticate }: Deps): FastifyPluginAsync =>
  async (app) => {
    app.addHook('preHandler', authenticate);

    app.post<{ Params: { boardId: string } }>('/:boardId/ai/jobs', async (request, reply) => {
      const input = createAiJobSchema.parse(request.body);
      const job = await aiService.createJob(request.user!.id, request.params.boardId, input);
      return reply.status(202).send({ job });
    });

    app.get<{ Params: { boardId: string; jobId: string } }>(
      '/:boardId/ai/jobs/:jobId',
      async (request) => ({
        job: await aiService.getJob(request.user!.id, request.params.boardId, request.params.jobId),
      }),
    );
  };

const progressSchema = z.object({ progress: z.number(), message: z.string().max(200) });
const failSchema = z.object({ error: z.string().max(500) });

function sameSecret(given: unknown, expected: string): boolean {
  if (typeof given !== 'string') return false;
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

/** Routes under /api/internal/ai: only the worker, identified by a shared secret. */
export const aiWorkerRoutes =
  ({
    aiService,
    workerSecret,
  }: {
    aiService: AiService;
    workerSecret: string;
  }): FastifyPluginAsync =>
  async (app) => {
    app.addHook('preHandler', async (request) => {
      if (!sameSecret(request.headers['x-worker-secret'], workerSecret)) {
        throw AppError.unauthorized('Invalid worker credentials');
      }
    });

    // The worker asks every second or so; logging each ask would bury everything else.
    app.post('/claim', { logLevel: 'warn' }, async () => ({ job: await aiService.claim() }));

    app.post<{ Params: { jobId: string } }>('/jobs/:jobId/progress', async (request, reply) => {
      const { progress, message } = progressSchema.parse(request.body);
      await aiService.progress(request.params.jobId, progress, message);
      return reply.status(204).send();
    });

    app.post<{ Params: { jobId: string } }>('/jobs/:jobId/complete', async (request, reply) => {
      await aiService.complete(
        request.params.jobId,
        (request.body as { result?: unknown })?.result,
      );
      return reply.status(204).send();
    });

    app.post<{ Params: { jobId: string } }>('/jobs/:jobId/fail', async (request, reply) => {
      const { error } = failSchema.parse(request.body);
      await aiService.fail(request.params.jobId, error);
      return reply.status(204).send();
    });
  };
