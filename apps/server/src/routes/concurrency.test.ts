import { createObject, getObject, listObjects, patchObject } from '@mirro/shared';
import type { FastifyInstance } from 'fastify';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createTestApp } from '../testing/harness.js';
import { TestSyncClient, waitFor } from '../testing/sync-client.js';

let app: FastifyInstance;
let baseUrl: string;
let boardId: string;
let tokens: { owner: string; editor: string };
const clients: TestSyncClient[] = [];

const sticky = { type: 'sticky', x: 0, y: 0, w: 100, h: 100, text: '' } as const;

const connect = (token: string) => {
  const client = new TestSyncClient(baseUrl, boardId, token);
  clients.push(client);
  return client;
};

const rest = (method: 'GET' | 'POST', token: string, payload?: object) =>
  app.inject({
    method,
    url: `/api/boards/${boardId}/objects`,
    headers: { authorization: `Bearer ${token}` },
    payload,
  });

beforeEach(async () => {
  app = await createTestApp({ EVAL_MODE: 'true' }, { compactEvery: 50 });
  await app.listen({ port: 0, host: '127.0.0.1' });
  const address = app.server.address();
  baseUrl = `ws://127.0.0.1:${typeof address === 'object' && address ? address.port : 0}`;
  const session = (await app.inject({ method: 'POST', url: '/api/eval/session' })).json();
  boardId = session.board_id;
  tokens = { owner: session.owner_token, editor: session.editor_token };
});

afterEach(async () => {
  await Promise.all(clients.splice(0).map((c) => c.close()));
  await app.close();
});

describe('many people editing at once', () => {
  it('keeps every edit from 6 browsers and concurrent REST calls, and all replicas converge', async () => {
    const browsers = [
      ...[1, 2, 3].map(() => connect(tokens.owner)),
      ...[1, 2, 3].map(() => connect(tokens.editor)),
    ];
    await Promise.all(browsers.map((b) => b.synced));

    // One shared object that everybody keeps modifying, to force same-field conflicts.
    const shared = createObject(browsers[0]!.doc, sticky);
    await waitFor(() => browsers.every((b) => getObject(b.doc, shared.id) !== null));

    const PER_BROWSER = 40;
    const REST_CALLS = 30;

    const browserWork = browsers.map(async (browser, index) => {
      for (let i = 0; i < PER_BROWSER; i++) {
        createObject(browser.doc, { ...sticky, text: `b${index}-${i}` });
        patchObject(browser.doc, shared.id, { x: index * 1000 + i, text: `last-by-${index}` });
        if (i % 10 === 0) await new Promise((resolve) => setTimeout(resolve, 1));
      }
    });
    const restWork = Promise.all(
      Array.from({ length: REST_CALLS }, (_, i) =>
        rest('POST', tokens.editor, { ...sticky, text: `rest-${i}` }),
      ),
    );
    await Promise.all([...browserWork, restWork]);

    const expected = 1 + browsers.length * PER_BROWSER + REST_CALLS;
    await waitFor(() => browsers.every((b) => listObjects(b.doc).length === expected), 15000);

    // Every browser holds the identical board, including the conflicted field.
    const snapshot = (doc: (typeof browsers)[number]['doc']) =>
      JSON.stringify(listObjects(doc).sort((a, b) => a.id.localeCompare(b.id)));
    const reference = snapshot(browsers[0]!.doc);
    for (const browser of browsers) expect(snapshot(browser.doc)).toBe(reference);

    // The server's own copy, read through REST, agrees and lost nothing.
    const fromRest = (await rest('GET', tokens.owner)).json().objects;
    expect(fromRest).toHaveLength(expected);
    expect(JSON.stringify([...fromRest].sort((a, b) => a.id.localeCompare(b.id)))).toBe(reference);
  }, 40000);

  it('serves a 2,000-object board to a new browser in under 2 seconds', async () => {
    const seeder = connect(tokens.owner);
    await seeder.synced;
    for (let i = 0; i < 2000; i++) {
      createObject(seeder.doc, { ...sticky, x: (i % 50) * 130, y: Math.floor(i / 50) * 130 });
    }
    // Wait until the server's copy has everything before timing the cold load.
    await new Promise<void>((resolve, reject) => {
      const started = Date.now();
      const poll = async () => {
        const count = (await rest('GET', tokens.owner)).json().objects.length;
        if (count === 2000) return resolve();
        if (Date.now() - started > 20000) return reject(new Error('seed did not reach server'));
        setTimeout(poll, 50);
      };
      void poll();
    });

    const started = Date.now();
    const fresh = connect(tokens.editor);
    await fresh.synced;
    const elapsed = Date.now() - started;

    expect(listObjects(fresh.doc)).toHaveLength(2000);
    expect(elapsed).toBeLessThan(2000);
  }, 60000);
});
