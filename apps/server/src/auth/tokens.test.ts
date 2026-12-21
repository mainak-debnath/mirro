import { describe, expect, it } from 'vitest';
import { createTokenService } from './tokens.js';

const SECRET = 'a-test-secret-that-is-long-enough';

describe('token service', () => {
  it('round-trips a user id', async () => {
    const tokens = createTokenService(SECRET);
    const token = await tokens.sign('user-1');
    expect(await tokens.verify(token)).toBe('user-1');
  });

  it('rejects a token signed with a different secret', async () => {
    const token = await createTokenService('another-secret-of-sufficient-length').sign('user-1');
    expect(await createTokenService(SECRET).verify(token)).toBeNull();
  });

  it('rejects a tampered token', async () => {
    const tokens = createTokenService(SECRET);
    const token = await tokens.sign('user-1');
    expect(await tokens.verify(token.slice(0, -2) + 'xx')).toBeNull();
  });

  it('rejects garbage', async () => {
    expect(await createTokenService(SECRET).verify('not.a.jwt')).toBeNull();
  });
});
