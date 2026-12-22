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

const api = (
  method: 'GET' | 'POST' | 'PATCH' | 'DELETE',
  url: string,
  token?: string,
  payload?: object,
) =>
  app.inject({ method, url, headers: token ? { authorization: `Bearer ${token}` } : {}, payload });

const comments = () => `/api/boards/${s.board_id}/comments`;
const post = (token: string, body: string, objectId?: string) =>
  api('POST', comments(), token, { body, objectId });

beforeEach(async () => {
  app = await createTestApp({ EVAL_MODE: 'true' });
  s = (await api('POST', '/api/eval/session')).json();
});
afterEach(() => app.close());

describe('comments', () => {
  it('lets commenters and above write, and everyone read', async () => {
    expect((await post(s.commenter_token, 'looks good', 'obj-1')).statusCode).toBe(201);
    expect((await post(s.editor_token, 'thanks', 'obj-1')).statusCode).toBe(201);
    expect((await post(s.viewer_token, 'nope')).statusCode).toBe(403);
    expect((await api('POST', comments(), s.owner_token, { body: '   ' })).statusCode).toBe(400);

    const list = (await api('GET', comments(), s.viewer_token)).json().comments;
    expect(list.map((c: { body: string }) => c.body)).toEqual(['looks good', 'thanks']);
    expect(list[0].authorName).toBe('Eval commenter');
    expect(list[0].objectId).toBe('obj-1');
    expect((await api('GET', comments())).statusCode).toBe(401);
  });

  it('notifies a mentioned person once, and not the author', async () => {
    await post(s.editor_token, 'Hi @Eval viewer and @Eval editor, see this');

    const viewer = (await api('GET', '/api/notifications', s.viewer_token)).json();
    expect(viewer.unread).toBe(1);
    expect(viewer.notifications[0]).toMatchObject({ kind: 'mention', actorName: 'Eval editor' });
    expect(viewer.notifications[0].snippet).toContain('see this');

    const editor = (await api('GET', '/api/notifications', s.editor_token)).json();
    expect(editor.unread).toBe(0);
  });

  it('tells earlier participants about new comments on the same object', async () => {
    await post(s.commenter_token, 'first', 'obj-1');
    await post(s.editor_token, 'second', 'obj-1');
    await post(s.owner_token, 'elsewhere', 'obj-2');

    const first = (await api('GET', '/api/notifications', s.commenter_token)).json();
    expect(first.notifications.map((n: { kind: string }) => n.kind)).toEqual(['reply']);
    const owner = (await api('GET', '/api/notifications', s.owner_token)).json();
    expect(owner.unread).toBe(0);
  });

  it('marks notifications read', async () => {
    await post(s.editor_token, '@Eval viewer ping');
    await api('POST', '/api/notifications/read', s.viewer_token);
    const after = (await api('GET', '/api/notifications', s.viewer_token)).json();
    expect(after.unread).toBe(0);
    expect(after.notifications).toHaveLength(1);
  });

  it('resolves comments and limits deletion to the author or an owner', async () => {
    const id = (await post(s.commenter_token, 'to fix')).json().comment.id;
    const one = `${comments()}/${id}`;

    expect((await api('PATCH', one, s.viewer_token, { resolved: true })).statusCode).toBe(403);
    expect((await api('PATCH', one, s.editor_token, { resolved: true })).statusCode).toBe(204);
    const [resolved] = (await api('GET', comments(), s.owner_token)).json().comments;
    expect(resolved.resolvedAt).not.toBeNull();

    expect((await api('DELETE', one, s.editor_token)).statusCode).toBe(403);
    expect((await api('DELETE', one, s.commenter_token)).statusCode).toBe(204);

    const other = (await post(s.editor_token, 'mine')).json().comment.id;
    expect((await api('DELETE', `${comments()}/${other}`, s.owner_token)).statusCode).toBe(204);
    expect((await api('DELETE', `${comments()}/${other}`, s.owner_token)).statusCode).toBe(404);
  });
});
