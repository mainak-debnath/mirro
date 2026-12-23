import type { FastifyPluginAsync, preHandlerAsyncHookHandler } from 'fastify';
import type { VoiceService } from '../services/voice.js';

interface Deps {
  voiceService: VoiceService;
  authenticate: preHandlerAsyncHookHandler;
}

/** Routes under /api/boards for voice notes. */
export const voiceRoutes =
  ({ voiceService, authenticate }: Deps): FastifyPluginAsync =>
  async (app) => {
    app.addHook('preHandler', authenticate);

    /** Tells the board page whether server-side transcription is configured. */
    app.get('/:boardId/voice', async () => ({ streaming: voiceService.available }));

    app.post<{ Params: { boardId: string } }>('/:boardId/voice/token', async (request) =>
      voiceService.createToken(request.user!.id, request.params.boardId),
    );
  };
