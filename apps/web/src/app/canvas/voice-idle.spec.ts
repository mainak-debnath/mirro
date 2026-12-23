import { describe, expect, it } from 'vitest';
import { IdleStop } from './voice-idle';

/** A clock we move by hand. */
function fakeClock() {
  let now = 0;
  let next = 1;
  const waiting = new Map<number, { at: number; fn: () => void }>();
  return {
    deps: {
      later: (fn: () => void, ms: number) => {
        const id = next++;
        waiting.set(id, { at: now + ms, fn });
        return id;
      },
      cancel: (id: unknown) => void waiting.delete(id as number),
    },
    advance(ms: number) {
      now += ms;
      for (const [id, item] of [...waiting]) {
        if (item.at <= now) {
          waiting.delete(id);
          item.fn();
        }
      }
    },
  };
}

describe('IdleStop', () => {
  it('fires once after the wait', () => {
    const clock = fakeClock();
    let fired = 0;
    const idle = new IdleStop(() => fired++, clock.deps);
    idle.arm(5000);
    clock.advance(4999);
    expect(fired).toBe(0);
    clock.advance(1);
    expect(fired).toBe(1);
    clock.advance(10_000);
    expect(fired).toBe(1);
  });

  it('starts the wait again every time it is armed', () => {
    const clock = fakeClock();
    let fired = 0;
    const idle = new IdleStop(() => fired++, clock.deps);
    idle.arm(5000);
    clock.advance(4000);
    idle.arm(5000);
    clock.advance(4000);
    expect(fired).toBe(0);
    clock.advance(1000);
    expect(fired).toBe(1);
  });

  it('does nothing once cleared', () => {
    const clock = fakeClock();
    let fired = 0;
    const idle = new IdleStop(() => fired++, clock.deps);
    idle.arm(1000);
    idle.clear();
    clock.advance(5000);
    expect(fired).toBe(0);
  });
});
