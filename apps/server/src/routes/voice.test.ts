import type { FastifyInstance } from 'fastify';
import { describe, expect, it } from 'vitest';
import { buildApp } from '../app.js';
import { loadConfig } from '../config.js';
import { migrate } from '../db/migrate.js';
import { createPgliteDb } from '../db/pglite.js';

interface Session {
  board_id: string;
  owner_token: string;
  viewer_token: string;
}

async function boot(env: NodeJS.ProcessEnv, fetchImpl?: typeof fetch) {
  const db = await createPgliteDb();
  await migrate(db);
  const config = loadConfig({ NODE_ENV: 'test', EVAL_MODE: 'true', ...env });
  const app: FastifyInstance = buildApp({ config, db, fetchImpl });
  const s = (await app.inject({ method: 'POST', url: '/api/eval/session' })).json<Session>();
  const call = (method: 'GET' | 'POST', url: string, token?: string) =>
    app.inject({
      method,
      url,
      headers: token ? { authorization: `Bearer ${token}` } : {},
    });
  return { app, s, call };
}

const goodFetch = (calls: { url: string; init: RequestInit }[]) =>
  (async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    return new Response(JSON.stringify({ token: 'temp-123', expires_in_seconds: 60 }), {
      status: 200,
    });
  }) as unknown as typeof fetch;

describe('voice tokens', () => {
  it('mints a short-lived token with the server key, and never returns the key', async () => {
    const calls: { url: string; init: RequestInit }[] = [];
    const { s, call } = await boot({ ASSEMBLYAI_API_KEY: 'secret-key' }, goodFetch(calls));

    const res = await call('POST', `/api/boards/${s.board_id}/voice/token`, s.owner_token);
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({
      token: 'temp-123',
      speechModel: 'assemblyai-stt-3-7-realtime',
    });
    expect(res.body).not.toContain('secret-key');

    expect(calls[0]!.url).toBe('https://token.assemblyai.com/v1/token');
    expect((calls[0]!.init.headers as Record<string, string>).authorization).toBe('secret-key');
    expect(JSON.parse(calls[0]!.init.body as string)).toEqual({
      product: 'streaming',
      expires_in_seconds: 60,
    });
  });

  it('reports availability so the page can choose an engine', async () => {
    const on = await boot({ ASSEMBLYAI_API_KEY: 'k' }, goodFetch([]));
    const off = await boot({});
    const get = (b: typeof on) =>
      b.call('GET', `/api/boards/${b.s.board_id}/voice`, b.s.owner_token);
    expect((await get(on)).json()).toEqual({ streaming: true });
    expect((await get(off)).json()).toEqual({ streaming: false });
  });

  it('answers 503 when no key is set, so the client falls back to the browser engine', async () => {
    const { s, call } = await boot({});
    const res = await call('POST', `/api/boards/${s.board_id}/voice/token`, s.owner_token);
    expect(res.statusCode).toBe(503);
    expect(res.json().error.code).toBe('voice_unavailable');
  });

  it('is for people who can edit, and needs sign-in', async () => {
    const { s, call } = await boot({ ASSEMBLYAI_API_KEY: 'k' }, goodFetch([]));
    const url = `/api/boards/${s.board_id}/voice/token`;
    expect((await call('POST', url, s.viewer_token)).statusCode).toBe(403);
    expect((await call('POST', url)).statusCode).toBe(401);
  });

  it('limits how fast one person can start sessions', async () => {
    const { s, call } = await boot({ ASSEMBLYAI_API_KEY: 'k' }, goodFetch([]));
    const url = `/api/boards/${s.board_id}/voice/token`;
    const codes: number[] = [];
    for (let i = 0; i < 6; i++) codes.push((await call('POST', url, s.owner_token)).statusCode);
    expect(codes).toEqual([200, 200, 200, 200, 429, 429]);
  });

  it('turns an upstream failure into a clean 502', async () => {
    const failing = (async () => new Response('nope', { status: 401 })) as unknown as typeof fetch;
    const { s, call } = await boot({ ASSEMBLYAI_API_KEY: 'k' }, failing);
    const res = await call('POST', `/api/boards/${s.board_id}/voice/token`, s.owner_token);
    expect(res.statusCode).toBe(502);
    expect(res.json().error.code).toBe('voice_unavailable');
  });
});
