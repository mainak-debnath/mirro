import { describe, expect, it } from 'vitest';
import { loadConfig } from './config.js';

describe('loadConfig', () => {
  it('applies defaults', () => {
    const config = loadConfig({});
    expect(config.PORT).toBe(4000);
    expect(config.EVAL_MODE).toBe(false);
  });

  it('parses EVAL_MODE and PORT from strings', () => {
    const config = loadConfig({ EVAL_MODE: 'true', PORT: '8080' });
    expect(config.EVAL_MODE).toBe(true);
    expect(config.PORT).toBe(8080);
  });

  it('rejects a malformed value with a readable message', () => {
    expect(() => loadConfig({ PORT: 'abc' })).toThrow(/PORT/);
  });

  it('refuses the default JWT secret in production', () => {
    expect(() => loadConfig({ NODE_ENV: 'production' })).toThrow(/JWT_SECRET/);
  });

  it('uses the signing secret for the worker in production unless told otherwise', () => {
    const base = { NODE_ENV: 'production', JWT_SECRET: 'a-long-signing-secret' };
    expect(loadConfig(base).WORKER_SECRET).toBe('a-long-signing-secret');
    expect(loadConfig({ ...base, WORKER_SECRET: 'another-long-secret-1' }).WORKER_SECRET).toBe(
      'another-long-secret-1',
    );
  });
});
