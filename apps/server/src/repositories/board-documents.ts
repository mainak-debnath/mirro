import type { Db } from '../db/index.js';

export interface StoredBoard {
  /** Full-state snapshot, if the board has been compacted before. */
  snapshot: Uint8Array | null;
  /** Updates made after the snapshot, oldest first. */
  updates: Uint8Array[];
  /** Id of the newest update that is already folded into the snapshot (0 if none). */
  snapshotUpToId: number;
  /** Id of the newest update overall (0 if the board has never been edited). */
  lastUpdateId: number;
}

const bytes = (value: Uint8Array) => new Uint8Array(value);

/**
 * Storage for board documents: an append-only log of Yjs updates plus an
 * occasional snapshot. Append is cheap, so every edit is saved immediately;
 * compaction keeps the log short so loading a large board stays fast.
 */
export class BoardDocumentsRepository {
  constructor(private readonly db: Db) {}

  async load(boardId: string): Promise<StoredBoard> {
    // Both queries run at once: with a remote database each one is a network round trip, and
    // this sits on the path of every board open. The updates query reads the snapshot's
    // position itself, so it does not have to wait for the first answer.
    const [snapshots, updates] = await Promise.all([
      this.db.query<{ data: Uint8Array; up_to_id: string }>(
        'SELECT data, up_to_id FROM board_snapshots WHERE board_id = $1',
        [boardId],
      ),
      this.db.query<{ id: string; data: Uint8Array }>(
        `SELECT id, data FROM board_updates
          WHERE board_id = $1
            AND id > COALESCE((SELECT up_to_id FROM board_snapshots WHERE board_id = $1), 0)
          ORDER BY id`,
        [boardId],
      ),
    ]);
    const snapshotUpToId = Number(snapshots[0]?.up_to_id ?? 0);

    return {
      snapshot: snapshots[0] ? bytes(snapshots[0].data) : null,
      updates: updates.map((row) => bytes(row.data)),
      snapshotUpToId,
      lastUpdateId: updates.length ? Number(updates[updates.length - 1]!.id) : snapshotUpToId,
    };
  }

  /** Appends one update and returns its id. */
  async appendUpdate(boardId: string, update: Uint8Array): Promise<number> {
    const rows = await this.db.query<{ id: string }>(
      'INSERT INTO board_updates (board_id, data) VALUES ($1, $2) RETURNING id',
      [boardId, Buffer.from(update)],
    );
    return Number(rows[0]!.id);
  }

  /**
   * Stores `state` as the new snapshot and deletes the updates it now contains.
   * `upToId` must be the id of the last update that was applied to `state`;
   * updates appended after that stay in the log for the next load.
   */
  async saveSnapshot(boardId: string, state: Uint8Array, upToId: number): Promise<void> {
    await this.db.transaction(async (tx) => {
      await tx.query(
        `INSERT INTO board_snapshots (board_id, data, up_to_id) VALUES ($1, $2, $3)
         ON CONFLICT (board_id) DO UPDATE
           SET data = EXCLUDED.data, up_to_id = EXCLUDED.up_to_id, updated_at = now()`,
        [boardId, Buffer.from(state), upToId],
      );
      await tx.query('DELETE FROM board_updates WHERE board_id = $1 AND id <= $2', [
        boardId,
        upToId,
      ]);
    });
  }
}
