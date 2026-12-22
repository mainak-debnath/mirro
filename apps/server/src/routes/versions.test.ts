import { listObjects } from '@mirro/shared';
import type { FastifyInstance } from 'fastify';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createTestApp } from '../testing/harness.js';
import { TestSyncClient, waitFor } from '../testing/sync-client.js';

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

const api = (
  method: 'GET' | 'POST' | 'PATCH' | 'DELETE',
  url: string,
  token?: string,
  payload?: object,
) =>
  app.inject({ method, url, headers: token ? { authorization: `Bearer ${token}` } : {}, payload });

const objects = () => `/api/boards/${session.board_id}/objects`;
const versions = () => `/api/boards/${session.board_id}/versions`;
const names = async () =>
  ((await api('GET', objects(), session.owner_token)).json().objects as { text: string }[])
    .map((o) => o.text)
    .sort();
const add = (text: string) =>
  api('POST', objects(), session.editor_token, {
    type: 'sticky',
    x: 0,
    y: 0,
    w: 100,
    h: 100,
    text,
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

describe('version history', () => {
  it('saves a version and brings the board back to it, keeping a way back', async () => {
    await add('keep');
    const saved = await api('POST', versions(), session.editor_token, { label: 'Start' });
    expect(saved.statusCode).toBe(201);

    await add('added later');
    const list = (await api('GET', objects(), session.owner_token)).json().objects;
    await api(
      'PATCH',
      `${objects()}/${list.find((o: { text: string }) => o.text === 'keep').id}`,
      session.editor_token,
      {
        text: 'edited',
      },
    );
    expect(await names()).toEqual(['added later', 'edited']);

    const restore = await api(
      'POST',
      `${versions()}/${saved.json().id}/restore`,
      session.owner_token,
    );
    expect(restore.statusCode).toBe(204);
    expect(await names()).toEqual(['keep']);

    const history = (await api('GET', versions(), session.viewer_token)).json().versions;
    expect(history.map((v: { label: string }) => v.label)).toEqual(['Before restore', 'Start']);
  });

  it('restoring is visible to browsers that are connected right now', async () => {
    await add('one');
    const saved = (await api('POST', versions(), session.owner_token, { label: 'v1' })).json();
    await add('two');

    const browser = new TestSyncClient(baseUrl, session.board_id, session.viewer_token);
    clients.push(browser);
    await browser.synced;
    await waitFor(() => listObjects(browser.doc).length === 2);

    await api('POST', `${versions()}/${saved.id}/restore`, session.owner_token);
    await waitFor(() => listObjects(browser.doc).length === 1);
    expect(listObjects(browser.doc)[0]!.text).toBe('one');
  });

  it('enforces who may save and restore', async () => {
    const saved = (await api('POST', versions(), session.owner_token, {})).json();
    const restore = `${versions()}/${saved.id}/restore`;

    expect((await api('POST', versions(), session.viewer_token, {})).statusCode).toBe(403);
    expect((await api('POST', versions(), session.commenter_token, {})).statusCode).toBe(403);
    expect((await api('POST', restore, session.viewer_token)).statusCode).toBe(403);
    expect((await api('POST', restore, session.commenter_token)).statusCode).toBe(403);
    expect((await api('GET', versions(), session.viewer_token)).statusCode).toBe(200);
    expect((await api('GET', versions())).statusCode).toBe(401);
    expect((await api('POST', restore, session.editor_token)).statusCode).toBe(204);
  });

  it('reports a missing version as not found', async () => {
    expect((await api('POST', `${versions()}/9999/restore`, session.owner_token)).statusCode).toBe(
      404,
    );
    expect((await api('POST', `${versions()}/abc/restore`, session.owner_token)).statusCode).toBe(
      404,
    );
  });
});
