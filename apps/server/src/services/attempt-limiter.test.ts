import { describe, expect, it } from 'vitest';
import { AttemptLimiter } from './attempt-limiter.js';

describe('AttemptLimiter', () => {
  it('allows the first tries and blocks after the limit', () => {
    const limiter = new AttemptLimiter(3, 60_000, () => 0);
    for (let i = 0; i < 3; i++) {
      limiter.check('a');
      limiter.failed('a');
    }
    expect(() => limiter.check('a')).toThrow(/Too many failed attempts/);
    expect(() => limiter.check('b')).not.toThrow();
  });

  it('lets a person back in once the window has passed, and says how long is left', () => {
    let now = 0;
    const limiter = new AttemptLimiter(2, 5 * 60_000, () => now);
    limiter.failed('a');
    limiter.failed('a');
    expect(() => limiter.check('a')).toThrow('Try again in 5 minutes.');
    now = 4 * 60_000 + 1;
    expect(() => limiter.check('a')).toThrow('Try again in 1 minute.');
    now = 5 * 60_000;
    expect(() => limiter.check('a')).not.toThrow();
  });

  it('clears the count on success', () => {
    const limiter = new AttemptLimiter(2, 60_000, () => 0);
    limiter.failed('a');
    limiter.succeeded('a');
    limiter.failed('a');
    expect(() => limiter.check('a')).not.toThrow();
  });
});
