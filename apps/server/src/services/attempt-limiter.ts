import { AppError } from '../errors.js';

interface Entry {
  failures: number;
  resetAt: number;
}

/**
 * Counts failed attempts per key (here: per email) and refuses further tries for a while once
 * there are too many. A correct attempt clears the count. Kept in memory, which is enough for one
 * server: it only has to slow down someone guessing passwords.
 */
export class AttemptLimiter {
  private readonly entries = new Map<string, Entry>();

  constructor(
    private readonly maxFailures = 10,
    private readonly windowMs = 10 * 60_000,
    private readonly now: () => number = Date.now,
  ) {}

  /** Throws a 429 if this key has used up its attempts. */
  check(key: string): void {
    const entry = this.live(key);
    if (entry && entry.failures >= this.maxFailures) {
      const minutes = Math.max(1, Math.ceil((entry.resetAt - this.now()) / 60_000));
      throw AppError.tooManyRequests(
        `Too many failed attempts. Try again in ${minutes} minute${minutes === 1 ? '' : 's'}.`,
      );
    }
  }

  failed(key: string): void {
    this.prune();
    const entry = this.live(key);
    if (entry) entry.failures += 1;
    else this.entries.set(key, { failures: 1, resetAt: this.now() + this.windowMs });
  }

  succeeded(key: string): void {
    this.entries.delete(key);
  }

  private live(key: string): Entry | undefined {
    const entry = this.entries.get(key);
    if (entry && entry.resetAt <= this.now()) {
      this.entries.delete(key);
      return undefined;
    }
    return entry;
  }

  /** Keeps the map from growing forever when many different emails are tried. */
  private prune(): void {
    if (this.entries.size < 5000) return;
    const now = this.now();
    for (const [key, entry] of this.entries) if (entry.resetAt <= now) this.entries.delete(key);
  }
}
