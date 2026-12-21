/**
 * The only database surface the rest of the server depends on.
 *
 * Two drivers implement it: a real Postgres pool for production and an embedded
 * PGlite engine for local development and tests. Both speak the same SQL, so no
 * code outside `src/db` knows which one is running.
 */
export interface Queryable {
  /** Runs one parameterised statement and returns its rows. */
  query<T extends object = Record<string, unknown>>(
    sql: string,
    params?: readonly unknown[],
  ): Promise<T[]>;
  /** Runs one or more statements with no parameters (used by migrations). */
  exec(sql: string): Promise<void>;
}

export interface Db extends Queryable {
  /** Runs `fn` inside a transaction; commits on success, rolls back if it throws. */
  transaction<T>(fn: (tx: Queryable) => Promise<T>): Promise<T>;
  close(): Promise<void>;
}
