import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createPgliteDb } from './pglite.js';

describe('embedded database lock', () => {
  let dir: string;

  beforeEach(async () => {
    dir = await mkdtemp(path.join(os.tmpdir(), 'mirro-lock-'));
  });

  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  it('refuses a second opener while the first is running, and frees the folder on close', async () => {
    const dataDir = path.join(dir, 'pglite');
    const first = await createPgliteDb(dataDir);
    // The lock names this very process, so simulate "another process" with its parent.
    await writeFile(`${dataDir}.lock`, String(process.ppid));

    await expect(createPgliteDb(dataDir)).rejects.toThrow(/already using this database folder/);

    await first.close();
    expect(existsSync(`${dataDir}.lock`)).toBe(false);

    const again = await createPgliteDb(dataDir);
    await again.close();
  });

  it('takes over a lock left by a process that no longer exists', async () => {
    const dataDir = path.join(dir, 'pglite');
    await writeFile(`${dataDir}.lock`, '2147483646');
    const db = await createPgliteDb(dataDir);
    await db.close();
  });
});
