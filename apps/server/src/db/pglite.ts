import { mkdir, readFile, unlink, writeFile } from 'node:fs/promises';
import { unlinkSync } from 'node:fs';
import path from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import type { Db, Queryable } from './types.js';

type PgliteQueryable = Pick<PGlite, 'query' | 'exec'>;

function wrap(target: PgliteQueryable): Queryable {
  return {
    async query<T extends object>(sql: string, params: readonly unknown[] = []) {
      const result = await target.query<T>(sql, [...params]);
      return result.rows;
    },
    async exec(sql: string) {
      await target.exec(sql);
    },
  };
}

function isAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    // EPERM means the process exists but belongs to someone else.
    return (error as NodeJS.ErrnoException).code === 'EPERM';
  }
}

/**
 * The embedded database must only ever be opened by one process: two processes writing
 * the same folder corrupt it. A small lock file records who has it, so a second server
 * fails immediately with a clear message instead of damaging the data. A lock left
 * behind by a crashed process is recognised (its process is gone) and taken over.
 */
async function acquireLock(lockPath: string): Promise<() => void> {
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      await writeFile(lockPath, String(process.pid), { flag: 'wx' });
      let released = false;
      const release = (): void => {
        if (released) return;
        released = true;
        try {
          unlinkSync(lockPath);
        } catch {
          // Already gone; nothing to clean up.
        }
      };
      process.once('exit', release);
      return release;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
      const owner = Number.parseInt(await readFile(lockPath, 'utf8').catch(() => ''), 10);
      if (Number.isFinite(owner) && owner !== process.pid && isAlive(owner)) {
        throw new Error(
          `Another Mirro server (process ${owner}) is already using this database folder. ` +
            'Stop it first, or you may be running "pnpm dev" twice.',
          { cause: error },
        );
      }
      await unlink(lockPath).catch(() => undefined);
    }
  }
  throw new Error(`Could not take the database lock at ${lockPath}`);
}

/** Embedded Postgres. Pass a directory to persist data, or nothing to stay in memory. */
export async function createPgliteDb(dataDir?: string): Promise<Db> {
  let release: (() => void) | undefined;
  if (dataDir) {
    // PGlite creates the data directory itself but not its parents.
    await mkdir(path.dirname(dataDir), { recursive: true });
    release = await acquireLock(`${dataDir}.lock`);
  }

  try {
    const pglite = new PGlite(dataDir);
    await pglite.waitReady;

    return {
      ...wrap(pglite),
      transaction: (fn) => pglite.transaction((tx) => fn(wrap(tx))),
      close: async () => {
        await pglite.close();
        release?.();
      },
    };
  } catch (error) {
    release?.();
    throw error;
  }
}
