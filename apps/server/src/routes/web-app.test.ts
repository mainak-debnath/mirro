import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestApp } from '../testing/harness.js';

describe('serving the web app', () => {
  let dir: string;
  let app: FastifyInstance;

  beforeAll(async () => {
    dir = await mkdtemp(path.join(os.tmpdir(), 'mirro-web-'));
    await writeFile(path.join(dir, 'index.html'), '<html>mirro-shell</html>');
    await writeFile(path.join(dir, 'main.js'), 'console.log(1)');
    app = await createTestApp({ WEB_DIST: dir, EVAL_MODE: 'true' });
    await app.ready();
  });

  afterAll(async () => {
    await app.close();
    await rm(dir, { recursive: true, force: true });
  });

  it('serves real files as they are', async () => {
    const response = await app.inject({ url: '/main.js' });
    expect(response.statusCode).toBe(200);
    expect(response.body).toBe('console.log(1)');
  });

  it('falls back to index.html for client-side routes', async () => {
    const response = await app.inject({ url: '/boards/some-id' });
    expect(response.statusCode).toBe(200);
    expect(response.body).toContain('mirro-shell');
  });

  it('never caches the page but caches fingerprinted files', async () => {
    const page = await app.inject({ url: '/boards/x' });
    expect(page.headers['cache-control']).toBe('no-cache');
    const script = await app.inject({ url: '/main.js' });
    expect(script.headers['cache-control']).toContain('immutable');
  });

  it('answers a missing file with 404 rather than the app page', async () => {
    const response = await app.inject({ url: '/main-OLDHASH.js' });
    expect(response.statusCode).toBe(404);
    expect(response.body).not.toContain('mirro-shell');
  });

  it('never hides unknown API routes behind the app', async () => {
    const response = await app.inject({ url: '/api/nope' });
    expect(response.statusCode).toBe(404);
    expect(response.json().error.code).toBe('not_found');
  });

  it('accepts the eval hook with no body or an unusual content type', async () => {
    const bare = await app.inject({ method: 'POST', url: '/api/eval/session' });
    expect(bare.statusCode).toBe(201);
    const form = await app.inject({
      method: 'POST',
      url: '/api/eval/session',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      payload: 'a=1',
    });
    expect(form.statusCode).toBe(201);
  });

  it('keeps the API working alongside the app', async () => {
    const response = await app.inject({ url: '/api/health' });
    expect(response.statusCode).toBe(200);
  });
});
