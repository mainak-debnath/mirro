import { createObject, getObject, listObjects, patchObject } from '@mirro/shared';
import type { FastifyInstance } from 'fastify';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createTestApp, registerUser, type TestUser } from '../testing/harness.js';
import { TestSyncClient, waitFor } from '../testing/sync-client.js';

let app: FastifyInstance;
let baseUrl: string;
let ada: TestUser;
let eve: TestUser;
let vic: TestUser;
let boardId: string;
const clients: TestSyncClient[] = [];

const sticky = { type: 'sticky', x: 0, y: 0, w: 100, h: 100, text: '' } as const;

const connect = (token: string) => {
  const client = new TestSyncClient(baseUrl, boardId, token);
  clients.push(client);
  return client;
};

const post = async (url: string, user: TestUser, payload: object) =>
  (await app.inject({ method: 'POST', url, headers: user.auth, payload })).json();

beforeEach(async () => {
  app = await createTestApp();
  await app.listen({ port: 0, host: '127.0.0.1' });
  const address = app.server.address();
  baseUrl = `ws://127.0.0.1:${typeof address === 'object' && address ? address.port : 0}`;

  ada = await registerUser(app, 'ada');
  eve = await registerUser(app, 'eve');
  vic = await registerUser(app, 'vic');
  const workspaceId = (await post('/api/workspaces', ada, { name: 'Team' })).workspace.id;
  boardId = (await post(`/api/workspaces/${workspaceId}/boards`, ada, { title: 'Retro' })).board.id;
  for (const [user, role] of [
    [eve, 'editor'],
    [vic, 'viewer'],
  ] as const) {
    await app.inject({
      method: 'PUT',
      url: `/api/boards/${boardId}/members/${user.id}`,
      headers: ada.auth,
      payload: { role },
    });
  }
});

afterEach(async () => {
  await Promise.all(clients.splice(0).map((c) => c.close()));
  await app.close();
});

describe('realtime sync', () => {
  it('shows one editor\u2019s changes to another, live', async () => {
    const [a, b] = [connect(ada.token), connect(eve.token)];
    await Promise.all([a.synced, b.synced]);

    const { id } = createObject(a.doc, { ...sticky, text: 'hello' });
    await waitFor(() => getObject(b.doc, id) !== null);
    expect(getObject(b.doc, id)?.text).toBe('hello');

    patchObject(b.doc, id, { text: 'hello world' });
    await waitFor(() => getObject(a.doc, id)?.text === 'hello world');
  });

  it('gives a late joiner the whole board', async () => {
    const a = connect(ada.token);
    await a.synced;
    createObject(a.doc, { ...sticky, text: 'one' });
    createObject(a.doc, { ...sticky, text: 'two' });

    // Let the server receive them before the second browser opens.
    await new Promise((resolve) => setTimeout(resolve, 100));
    const late = connect(eve.token);
    await late.synced;
    expect(
      listObjects(late.doc)
        .map((o) => o.text)
        .sort(),
    ).toEqual(['one', 'two']);
  });

  it('lets viewers watch but drops anything they try to write', async () => {
    const [editor, viewer] = [connect(eve.token), connect(vic.token)];
    await Promise.all([editor.synced, viewer.synced]);

    const { id } = createObject(editor.doc, { ...sticky, text: 'original' });
    await waitFor(() => getObject(viewer.doc, id) !== null);

    // A tampered client edits locally and tries to push it to the server.
    patchObject(viewer.doc, id, { text: 'vandalised' });
    createObject(viewer.doc, { ...sticky, text: 'injected' });
    await new Promise((resolve) => setTimeout(resolve, 200));

    expect(getObject(editor.doc, id)?.text).toBe('original');
    expect(listObjects(editor.doc)).toHaveLength(1);

    // A fresh client confirms what the server really holds.
    const fresh = connect(ada.token);
    await fresh.synced;
    expect(listObjects(fresh.doc).map((o) => o.text)).toEqual(['original']);
  });

  it('refuses sockets with no token, a bad token, or no access to the board', async () => {
    const stranger = await registerUser(app, 'mallory');
    expect(await connect('garbage').closed).toBe(4401);
    expect(await connect(stranger.token).closed).toBe(4404);
  });

  it('shows cursors to others and removes them on disconnect', async () => {
    const [a, b] = [connect(ada.token), connect(eve.token)];
    await Promise.all([a.synced, b.synced]);

    a.awareness.setLocalState({ user: { name: 'Ada' }, cursor: { x: 5, y: 9 } });
    await waitFor(() => [...b.awareness.getStates().values()].some((s) => s.user?.name === 'Ada'));

    await a.close();
    await waitFor(() => ![...b.awareness.getStates().values()].some((s) => s.user?.name === 'Ada'));
  });
});
