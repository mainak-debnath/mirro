import { createObject, getObject, listObjects } from '@mirro/shared';
import { gunzipSync } from 'node:zlib';
import * as Y from 'yjs';
import type { FastifyInstance } from 'fastify';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { TestSyncClient, waitFor } from '../testing/sync-client.js';
import { createTestApp } from '../testing/harness.js';

interface Session {
  board_id: string;
  owner_token: string;
  editor_token: string;
  commenter_token: string;
  viewer_token: string;
}

let app: FastifyInstance;
let session: Session;
let baseUrl: string;
const clients: TestSyncClient[] = [];

const sticky = { type: 'sticky', x: 10, y: 20, w: 120, h: 120, text: 'note' };

const api = (
  method: 'GET' | 'POST' | 'PATCH' | 'DELETE',
  url: string,
  token?: string,
  payload?: object,
) =>
  app.inject({
    method,
    url,
    headers: token ? { authorization: `Bearer ${token}` } : {},
    payload,
  });

beforeEach(async () => {
  app = await createTestApp({ EVAL_MODE: 'true' });
  await app.listen({ port: 0, host: '127.0.0.1' });
  const address = app.server.address();
  baseUrl = `ws://127.0.0.1:${typeof address === 'object' && address ? address.port : 0}`;
  session = (await api('POST', '/api/eval/session')).json();
});

afterEach(async () => {
  await Promise.all(clients.splice(0).map((c) => c.close()));
  await app.close();
});

describe('POST /api/eval/session', () => {
  it('returns a board and one token per role', () => {
    expect(session).toEqual({
      board_id: expect.any(String),
      owner_token: expect.any(String),
      editor_token: expect.any(String),
      commenter_token: expect.any(String),
      viewer_token: expect.any(String),
    });
  });

  it('does not exist unless EVAL_MODE is on', async () => {
    const plain = await createTestApp();
    const response = await plain.inject({ method: 'POST', url: '/api/eval/session' });
    expect(response.statusCode).toBe(404);
    await plain.close();
  });
});

describe('object endpoints', () => {
  const url = () => `/api/boards/${session.board_id}/objects`;

  it('creates, lists and patches objects', async () => {
    const created = await api('POST', url(), session.editor_token, sticky);
    expect(created.statusCode).toBe(201);
    const { id } = created.json();

    const patched = await api('PATCH', `${url()}/${id}`, session.editor_token, {
      x: 99,
      text: 'moved',
    });
    expect(patched.statusCode).toBe(200);

    const listed = (await api('GET', url(), session.viewer_token)).json();
    expect(listed.objects).toEqual([
      expect.objectContaining({ id, type: 'sticky', x: 99, y: 20, w: 120, h: 120, text: 'moved' }),
    ]);
  });

  it('enforces roles: only owners and editors may write', async () => {
    for (const token of [session.commenter_token, session.viewer_token]) {
      expect((await api('POST', url(), token, sticky)).statusCode).toBe(403);
    }
    const { id } = (await api('POST', url(), session.owner_token, sticky)).json();
    expect((await api('PATCH', `${url()}/${id}`, session.viewer_token, { x: 1 })).statusCode).toBe(
      403,
    );
    expect((await api('GET', url(), session.commenter_token)).statusCode).toBe(200);
  });

  it('rejects missing tokens, bad payloads and unknown objects', async () => {
    expect((await api('GET', url())).statusCode).toBe(401);
    expect((await api('POST', url(), session.editor_token, { type: 'blob' })).statusCode).toBe(400);
    expect((await api('PATCH', `${url()}/nope`, session.editor_token, { x: 1 })).statusCode).toBe(
      404,
    );
  });

  it('shows REST edits live to connected browsers, and browser edits over REST', async () => {
    const browser = new TestSyncClient(baseUrl, session.board_id, session.viewer_token);
    clients.push(browser);
    await browser.synced;

    const { id } = (await api('POST', url(), session.editor_token, sticky)).json();
    await waitFor(() => getObject(browser.doc, id) !== null);

    await api('PATCH', `${url()}/${id}`, session.editor_token, { text: 'live!' });
    await waitFor(() => getObject(browser.doc, id)?.text === 'live!');

    const editor = new TestSyncClient(baseUrl, session.board_id, session.editor_token);
    clients.push(editor);
    await editor.synced;
    const fromBrowser = createObject(editor.doc, {
      type: 'rect',
      x: 0,
      y: 0,
      w: 5,
      h: 5,
      text: '',
    });

    // The browser's edit reaches the server's document, which REST reads from.
    await waitFor(() => getObject(browser.doc, fromBrowser.id) !== null);
    const listed = (await api('GET', url(), session.owner_token)).json().objects;
    expect(listed.map((o: { id: string }) => o.id)).toContain(fromBrowser.id);
    expect(listObjects(browser.doc)).toHaveLength(2);
  });
});

describe('GET /api/boards/:id/state', () => {
  const stateUrl = () => `/api/boards/${session.board_id}/state`;

  it('returns the whole board, gzipped, as an update a fresh document can apply', async () => {
    for (const text of ['one', 'two', 'three']) {
      await api('POST', `/api/boards/${session.board_id}/objects`, session.editor_token, {
        ...sticky,
        text,
      });
    }
    const res = await api('GET', stateUrl(), session.viewer_token);
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-encoding']).toBe('gzip');
    expect(res.headers['cache-control']).toBe('no-store');

    const doc = new Y.Doc();
    Y.applyUpdate(doc, gunzipSync(res.rawPayload));
    expect(
      listObjects(doc)
        .map((o) => o.text)
        .sort(),
    ).toEqual(['one', 'three', 'two']);
  });

  it('is for people who can read the board, and needs sign-in', async () => {
    expect((await api('GET', stateUrl())).statusCode).toBe(401);
    expect((await api('GET', stateUrl(), 'not-a-token')).statusCode).toBe(401);
    const stranger = await api(
      'GET',
      '/api/boards/00000000-0000-4000-8000-000000000000/state',
      session.owner_token,
    );
    expect(stranger.statusCode).toBe(404);
  });

  it('only sends what the websocket would have, so a client with it has nothing left to download', async () => {
    await api('POST', `/api/boards/${session.board_id}/objects`, session.editor_token, sticky);
    const res = await api('GET', stateUrl(), session.owner_token);
    const doc = new Y.Doc();
    Y.applyUpdate(doc, gunzipSync(res.rawPayload));
    const fresh = await api('GET', `/api/boards/${session.board_id}/objects`, session.owner_token);
    expect(listObjects(doc)).toHaveLength(fresh.json().objects.length);
  });
});
