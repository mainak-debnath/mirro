import type { FastifyInstance } from 'fastify';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createTestApp } from '../testing/harness.js';

interface Session {
  board_id: string;
  owner_token: string;
  editor_token: string;
  commenter_token: string;
  viewer_token: string;
}

let app: FastifyInstance;
let s: Session;
const worker = { 'x-worker-secret': 'dev-only-worker-secret' };

const api = (
  method: 'GET' | 'POST',
  url: string,
  token?: string,
  payload?: object,
  headers: Record<string, string> = {},
) =>
  app.inject({
    method,
    url,
    headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), ...headers },
    payload,
  });

const jobs = () => `/api/boards/${s.board_id}/ai/jobs`;
const addNote = async (text: string) =>
  (
    await api('POST', `/api/boards/${s.board_id}/objects`, s.editor_token, {
      type: 'sticky',
      x: 0,
      y: 0,
      w: 100,
      h: 100,
      text,
    })
  ).json().id as string;

beforeEach(async () => {
  app = await createTestApp({ EVAL_MODE: 'true' });
  s = (await api('POST', '/api/eval/session')).json();
});
afterEach(() => app.close());

describe('asking for AI help', () => {
  it('queues a cluster job from the selected notes and saves a history point first', async () => {
    const a = await addNote('slow deploys');
    const b = await addNote('flaky tests');
    await addNote('not selected');

    const res = await api('POST', jobs(), s.editor_token, { kind: 'cluster', objectIds: [a, b] });
    expect(res.statusCode).toBe(202);
    expect(res.json().job).toMatchObject({ kind: 'cluster', status: 'queued', progress: 0 });

    const claimed = (await api('POST', '/api/internal/ai/claim', undefined, {}, worker)).json().job;
    expect(claimed.input.notes.map((n: { text: string }) => n.text).sort()).toEqual([
      'flaky tests',
      'slow deploys',
    ]);

    const history = (await api('GET', `/api/boards/${s.board_id}/versions`, s.owner_token)).json();
    expect(history.versions[0].label).toBe('Before AI cluster');
  });

  it('enforces roles and validates the request', async () => {
    const a = await addNote('one');
    const b = await addNote('two');
    const cluster = { kind: 'cluster', objectIds: [a, b] };

    expect((await api('POST', jobs(), s.viewer_token, cluster)).statusCode).toBe(403);
    expect((await api('POST', jobs(), s.commenter_token, cluster)).statusCode).toBe(403);
    expect((await api('POST', jobs(), undefined, cluster)).statusCode).toBe(401);
    expect((await api('POST', jobs(), s.editor_token, { kind: 'nope' })).statusCode).toBe(400);
    expect(
      (await api('POST', jobs(), s.editor_token, { kind: 'cluster', objectIds: [a] })).statusCode,
    ).toBe(400);
    expect(
      (await api('POST', jobs(), s.editor_token, { kind: 'cluster', objectIds: ['x', 'y'] }))
        .statusCode,
    ).toBe(400);
  });

  it('has nothing to summarise on an empty board', async () => {
    expect((await api('POST', jobs(), s.editor_token, { kind: 'summary' })).statusCode).toBe(400);
    await addNote('something');
    expect((await api('POST', jobs(), s.editor_token, { kind: 'summary' })).statusCode).toBe(202);
  });

  it('protects the worker endpoints with the shared secret', async () => {
    expect((await api('POST', '/api/internal/ai/claim')).statusCode).toBe(401);
    expect(
      (
        await api(
          'POST',
          '/api/internal/ai/claim',
          s.owner_token,
          {},
          { 'x-worker-secret': 'wrong-secret-value' },
        )
      ).statusCode,
    ).toBe(401);
    const none = await api('POST', '/api/internal/ai/claim', undefined, {}, worker);
    expect(none.json()).toEqual({ job: null });
  });
});

describe('a job from request to result', () => {
  it('shows progress, then the validated result, to anyone who can read the board', async () => {
    const created = (
      await api('POST', jobs(), s.editor_token, { kind: 'diagram', prompt: 'login flow' })
    ).json().job;
    const claimed = (await api('POST', '/api/internal/ai/claim', undefined, {}, worker)).json().job;
    expect(claimed.id).toBe(created.id);
    expect(claimed.input).toEqual({ prompt: 'login flow' });

    await api(
      'POST',
      `/api/internal/ai/jobs/${created.id}/progress`,
      undefined,
      { progress: 40, message: 'Thinking' },
      worker,
    );
    const mid = (await api('GET', `${jobs()}/${created.id}`, s.viewer_token)).json().job;
    expect(mid).toMatchObject({ status: 'running', progress: 40, message: 'Thinking' });

    const result = {
      nodes: [
        { id: 'a', label: 'Start', shape: 'ellipse' },
        { id: 'b', label: 'Login', shape: 'rect' },
      ],
      edges: [{ from: 'a', to: 'b' }],
    };
    const done = await api(
      'POST',
      `/api/internal/ai/jobs/${created.id}/complete`,
      undefined,
      { result },
      worker,
    );
    expect(done.statusCode).toBe(204);

    const final = (await api('GET', `${jobs()}/${created.id}`, s.viewer_token)).json().job;
    expect(final).toMatchObject({ status: 'done', progress: 100 });
    expect(final.result.nodes).toHaveLength(2);
  });

  it('fails the job when the worker returns the wrong shape', async () => {
    const created = (
      await api('POST', jobs(), s.editor_token, { kind: 'diagram', prompt: 'a flow' })
    ).json().job;
    await api('POST', '/api/internal/ai/claim', undefined, {}, worker);

    const bad = await api(
      'POST',
      `/api/internal/ai/jobs/${created.id}/complete`,
      undefined,
      { result: { nodes: 'x' } },
      worker,
    );
    expect(bad.statusCode).toBe(400);
    const job = (await api('GET', `${jobs()}/${created.id}`, s.owner_token)).json().job;
    expect(job.status).toBe('failed');
    expect(job.error).toMatch(/wrong shape/);
  });

  it('records a failure reported by the worker and never hands a job out twice', async () => {
    const created = (
      await api('POST', jobs(), s.editor_token, { kind: 'diagram', prompt: 'a flow' })
    ).json().job;
    await api('POST', '/api/internal/ai/claim', undefined, {}, worker);
    const second = await api('POST', '/api/internal/ai/claim', undefined, {}, worker);
    expect(second.json()).toEqual({ job: null });

    await api(
      'POST',
      `/api/internal/ai/jobs/${created.id}/fail`,
      undefined,
      { error: 'model unavailable' },
      worker,
    );
    const job = (await api('GET', `${jobs()}/${created.id}`, s.owner_token)).json().job;
    expect(job).toMatchObject({ status: 'failed', error: 'model unavailable' });
  });

  it('drops note ids that are not on the board from a cluster result', async () => {
    const a = await addNote('alpha');
    const b = await addNote('beta');
    const created = (
      await api('POST', jobs(), s.editor_token, { kind: 'cluster', objectIds: [a, b] })
    ).json().job;
    await api('POST', '/api/internal/ai/claim', undefined, {}, worker);
    await api(
      'POST',
      `/api/internal/ai/jobs/${created.id}/complete`,
      undefined,
      {
        result: { themes: [{ label: 'Greek', noteIds: [a, b, 'ghost'] }] },
      },
      worker,
    );
    const job = (await api('GET', `${jobs()}/${created.id}`, s.owner_token)).json().job;
    expect(job.result.themes[0].noteIds.sort()).toEqual([a, b].sort());
  });
});

describe('design critique', () => {
  const shape = async (type: 'rect' | 'ellipse', text: string) =>
    (
      await api('POST', `/api/boards/${s.board_id}/objects`, s.editor_token, {
        type,
        x: 0,
        y: 0,
        w: 120,
        h: 60,
        text,
      })
    ).json().id as string;

  it('sends shapes and connections to the worker and posts the answer as comments', async () => {
    const web = await shape('rect', 'Web app');
    const db = await shape('ellipse', 'Database');
    await api('POST', `/api/boards/${s.board_id}/objects`, s.editor_token, {
      type: 'connector',
      x: 0,
      y: 0,
      w: 10,
      h: 10,
      fromId: web,
      toId: db,
    });

    const created = await api('POST', jobs(), s.editor_token, { kind: 'critique' });
    expect(created.statusCode).toBe(202);

    const claimed = (await api('POST', '/api/internal/ai/claim', undefined, {}, worker)).json().job;
    expect(claimed.input.nodes.map((n: { text: string }) => n.text).sort()).toEqual([
      'Database',
      'Web app',
    ]);
    expect(claimed.input.edges).toEqual([{ from: web, to: db }]);

    const done = await api(
      'POST',
      `/api/internal/ai/jobs/${claimed.id}/complete`,
      undefined,
      {
        result: {
          comments: [
            { objectId: db, text: 'Single database: add a replica.' },
            { objectId: 'deleted-shape', text: 'No caching layer.' },
          ],
        },
      },
      worker,
    );
    expect(done.statusCode).toBe(204);

    const comments = (await api('GET', `/api/boards/${s.board_id}/comments`, s.viewer_token)).json()
      .comments;
    expect(comments).toHaveLength(2);
    expect(comments[0]).toMatchObject({ objectId: db, authorName: 'Mirro facilitator' });
    expect(comments[1]).toMatchObject({ objectId: null, body: 'No caching layer.' });
  });

  it('asks for more content when there is nothing to review', async () => {
    await shape('rect', 'Only one');
    const res = await api('POST', jobs(), s.editor_token, { kind: 'critique' });
    expect(res.statusCode).toBe(400);
  });
});
