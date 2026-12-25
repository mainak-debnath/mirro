import Fastify from 'fastify';
import { describe, expect, it } from 'vitest';
import { loggerOptions, redactUrl } from './log-redaction.js';

describe('redactUrl', () => {
  it('hides the login token of the websocket address', () => {
    expect(redactUrl('/ws/abc?token=secret.jwt.value')).toBe('/ws/abc?token=[redacted]');
    expect(redactUrl('/ws/abc?a=1&token=secret&b=2')).toBe('/ws/abc?a=1&token=[redacted]&b=2');
  });

  it('hides share link tokens in paths', () => {
    expect(redactUrl('/join/s3cret')).toBe('/join/[redacted]');
    expect(redactUrl('/api/share/s3cret/join')).toBe('/api/share/[redacted]/join');
    expect(redactUrl('/api/boards/b1/share-links/s3cret')).toBe(
      '/api/boards/b1/share-links/[redacted]',
    );
  });

  it('leaves other addresses alone', () => {
    expect(redactUrl('/api/boards/b1/share-links')).toBe('/api/boards/b1/share-links');
    expect(redactUrl('/api/boards/b1/objects')).toBe('/api/boards/b1/objects');
  });
});

describe('request log', () => {
  it('never contains the token', async () => {
    const lines: string[] = [];
    const app = Fastify({
      logger: { ...loggerOptions, stream: { write: (line: string) => lines.push(line) } },
    });
    app.get('/ws/:boardId', async () => 'ok');
    await app.inject('/ws/abc?token=secret.jwt.value');
    await app.inject('/missing?token=secret.jwt.value');
    await app.close();

    const log = lines.join('');
    expect(log).toContain('/ws/abc?token=[redacted]');
    expect(log).not.toContain('secret.jwt.value');
  });
});
