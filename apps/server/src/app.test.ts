import { describe, expect, it } from 'vitest';
import { buildApp } from './app.js';
import { loadConfig } from './config.js';
import { createPgliteDb } from './db/pglite.js';

describe('app', () => {
  it('answers the health check', async () => {
    const config = loadConfig({ NODE_ENV: 'test' });
    const app = buildApp({ config, db: await createPgliteDb() });
    const response = await app.inject({ method: 'GET', url: '/api/health' });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ status: 'ok' });
    await app.close();
  });
});
