import type { FastifyInstance } from 'fastify';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createTestApp, registerUser, type TestUser } from '../testing/harness.js';

let app: FastifyInstance;
let ada: TestUser;
let eve: TestUser;
let boardId: string;

const call = (method: 'GET' | 'POST' | 'DELETE', url: string, user: TestUser, payload?: object) =>
  app.inject({ method, url, headers: user.auth, payload });

const createLink = async (role: string) =>
  (await call('POST', `/api/boards/${boardId}/share-links`, ada, { role })).json().link
    .token as string;

beforeEach(async () => {
  app = await createTestApp();
  ada = await registerUser(app, 'ada');
  eve = await registerUser(app, 'eve');
  const workspaceId = (await call('POST', '/api/workspaces', ada, { name: 'Team' })).json()
    .workspace.id;
  boardId = (
    await call('POST', `/api/workspaces/${workspaceId}/boards`, ada, { title: 'Retro' })
  ).json().board.id;
});

afterEach(async () => {
  await app.close();
});

describe('share links', () => {
  it('grants the link role to whoever joins', async () => {
    const token = await createLink('commenter');
    const joined = await call('POST', `/api/share/${token}/join`, eve);
    expect(joined.json()).toEqual({ boardId, role: 'commenter' });
    expect((await call('GET', `/api/boards/${boardId}`, eve)).json().role).toBe('commenter');
  });

  it('never lowers the role of someone who already has more access', async () => {
    const token = await createLink('viewer');
    const joined = await call('POST', `/api/share/${token}/join`, ada);
    expect(joined.json().role).toBe('owner');
  });

  it('refuses revoked and unknown links', async () => {
    const token = await createLink('editor');
    await call('DELETE', `/api/boards/${boardId}/share-links/${token}`, ada);
    expect((await call('POST', `/api/share/${token}/join`, eve)).statusCode).toBe(404);
    expect((await call('POST', '/api/share/nonsense/join', eve)).statusCode).toBe(404);
  });

  it('lets only owners create links, and never an owner link', async () => {
    const token = await createLink('editor');
    await call('POST', `/api/share/${token}/join`, eve);

    const asEditor = await call('POST', `/api/boards/${boardId}/share-links`, eve, {
      role: 'viewer',
    });
    expect(asEditor.statusCode).toBe(403);

    const ownerLink = await call('POST', `/api/boards/${boardId}/share-links`, ada, {
      role: 'owner',
    });
    expect(ownerLink.statusCode).toBe(400);
  });
});
