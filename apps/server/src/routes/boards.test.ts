import type { FastifyInstance } from 'fastify';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createTestApp, registerUser, type TestUser } from '../testing/harness.js';

let app: FastifyInstance;
let ada: TestUser;
let eve: TestUser;
let workspaceId: string;
let boardId: string;

const call = (
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE',
  url: string,
  user: TestUser,
  payload?: object,
) => app.inject({ method, url, headers: user.auth, payload });

beforeEach(async () => {
  app = await createTestApp();
  ada = await registerUser(app, 'ada');
  eve = await registerUser(app, 'eve');
  workspaceId = (await call('POST', '/api/workspaces', ada, { name: 'Team' })).json().workspace.id;
  boardId = (
    await call('POST', `/api/workspaces/${workspaceId}/boards`, ada, { title: 'Retro' })
  ).json().board.id;
});

afterEach(async () => {
  await app.close();
});

describe('authentication', () => {
  it('requires a token on every workspace and board route', async () => {
    for (const url of ['/api/workspaces', '/api/boards', `/api/boards/${boardId}`]) {
      const response = await app.inject({ method: 'GET', url });
      expect(response.statusCode).toBe(401);
    }
  });
});

describe('workspaces and boards', () => {
  it('lets the creator list and open their board as owner', async () => {
    const list = await call('GET', '/api/boards', ada);
    expect(list.json().boards).toHaveLength(1);
    const open = await call('GET', `/api/boards/${boardId}`, ada);
    expect(open.json().role).toBe('owner');
  });

  it('hides boards and workspaces from outsiders', async () => {
    expect((await call('GET', `/api/boards/${boardId}`, eve)).statusCode).toBe(404);
    expect((await call('GET', `/api/workspaces/${workspaceId}/boards`, eve)).statusCode).toBe(404);
    expect((await call('GET', '/api/boards', eve)).json().boards).toHaveLength(0);
  });

  it('rejects invalid titles', async () => {
    const response = await call('POST', `/api/workspaces/${workspaceId}/boards`, ada, {
      title: '',
    });
    expect(response.statusCode).toBe(400);
  });
});

describe('member roles', () => {
  it('lets an owner grant roles and enforces them', async () => {
    await call('PUT', `/api/boards/${boardId}/members/${eve.id}`, ada, { role: 'viewer' });

    expect((await call('GET', `/api/boards/${boardId}`, eve)).json().role).toBe('viewer');
    expect(
      (await call('PATCH', `/api/boards/${boardId}`, eve, { title: 'Hacked' })).statusCode,
    ).toBe(403);
    expect((await call('DELETE', `/api/boards/${boardId}`, eve)).statusCode).toBe(403);
    expect(
      (await call('PUT', `/api/boards/${boardId}/members/${eve.id}`, eve, { role: 'owner' }))
        .statusCode,
    ).toBe(403);

    await call('PUT', `/api/boards/${boardId}/members/${eve.id}`, ada, { role: 'editor' });
    expect(
      (await call('PATCH', `/api/boards/${boardId}`, eve, { title: 'Renamed' })).statusCode,
    ).toBe(200);
    expect((await call('DELETE', `/api/boards/${boardId}`, eve)).statusCode).toBe(403);
  });

  it('refuses to remove the last owner', async () => {
    const response = await call('PUT', `/api/boards/${boardId}/members/${ada.id}`, ada, {
      role: 'viewer',
    });
    expect(response.statusCode).toBe(409);
  });

  it('only lets an owner delete the board', async () => {
    expect((await call('DELETE', `/api/boards/${boardId}`, ada)).statusCode).toBe(204);
    expect((await call('GET', `/api/boards/${boardId}`, ada)).statusCode).toBe(404);
  });
});
