import { AppError } from '../errors.js';
import type { BoardAccessService } from './board-access.js';

const TOKEN_URL = 'https://token.assemblyai.com/v1/token';

/** How long the browser has to open its connection after getting the token. */
const TOKEN_SECONDS = 60;

/** A person can start at most this many voice sessions per minute (AssemblyAI's free plan allows 5 new streams a minute in total). */
const PER_USER_PER_MINUTE = 4;

/** Speech model for live note-taking: the cheapest of the current streaming models. */
export const SPEECH_MODEL = 'assemblyai-stt-3-7-realtime';

export interface VoiceToken {
  token: string;
  expiresInSeconds: number;
  speechModel: string;
}

/**
 * Hands the browser a short-lived AssemblyAI token, so audio can go straight from the
 * microphone to the transcription service. The real API key never leaves the server.
 */
export class VoiceService {
  private readonly recent = new Map<string, number[]>();

  constructor(
    private readonly access: BoardAccessService,
    private readonly apiKey: string | undefined,
    private readonly fetchImpl: typeof fetch,
    private readonly now: () => number = Date.now,
  ) {}

  get available(): boolean {
    return Boolean(this.apiKey);
  }

  async createToken(userId: string, boardId: string): Promise<VoiceToken> {
    await this.access.require(userId, boardId, 'board:edit');
    if (!this.apiKey) {
      throw new AppError(503, 'voice_unavailable', 'Server-side voice transcription is not set up');
    }
    this.takeSlot(userId);

    let response: Response;
    try {
      response = await this.fetchImpl(TOKEN_URL, {
        method: 'POST',
        headers: { authorization: this.apiKey, 'content-type': 'application/json' },
        body: JSON.stringify({ product: 'streaming', expires_in_seconds: TOKEN_SECONDS }),
        signal: AbortSignal.timeout(8000),
      });
    } catch {
      throw new AppError(502, 'voice_unavailable', 'Could not reach the transcription service');
    }
    if (!response.ok) {
      throw new AppError(502, 'voice_unavailable', 'The transcription service refused the request');
    }
    const body = (await response.json().catch(() => null)) as { token?: unknown } | null;
    if (typeof body?.token !== 'string' || !body.token) {
      throw new AppError(502, 'voice_unavailable', 'The transcription service sent no token');
    }
    return { token: body.token, expiresInSeconds: TOKEN_SECONDS, speechModel: SPEECH_MODEL };
  }

  /** Sliding one-minute window per user, so nobody can mint tokens in a loop and burn the credits. */
  private takeSlot(userId: string): void {
    const now = this.now();
    const recent = (this.recent.get(userId) ?? []).filter((t) => now - t < 60_000);
    if (recent.length >= PER_USER_PER_MINUTE) {
      throw new AppError(
        429,
        'rate_limited',
        'Too many voice sessions. Wait a minute and try again.',
      );
    }
    recent.push(now);
    this.recent.set(userId, recent);
  }
}
