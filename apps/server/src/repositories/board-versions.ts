import type { Db } from '../db/index.js';

export interface VersionSummary {
  id: number;
  label: string;
  kind: 'manual' | 'auto';
  createdBy: string | null;
  createdByName: string | null;
  objectCount: number;
  createdAt: string;
}

export interface NewVersion {
  boardId: string;
  label: string;
  kind: 'manual' | 'auto';
  createdBy: string | null;
  objectCount: number;
  data: Uint8Array;
}

/** How many automatic versions are kept per board; manual ones are never pruned. */
export const AUTO_VERSIONS_KEPT = 20;

interface SummaryRow {
  id: string;
  label: string;
  kind: 'manual' | 'auto';
  created_by: string | null;
  created_by_name: string | null;
  object_count: number;
  created_at: Date | string;
}

export class BoardVersionsRepository {
  constructor(private readonly db: Db) {}

  async create(input: NewVersion): Promise<number> {
    const rows = await this.db.query<{ id: string }>(
      `INSERT INTO board_versions (board_id, label, kind, created_by, object_count, data)
       VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
      [
        input.boardId,
        input.label,
        input.kind,
        input.createdBy,
        input.objectCount,
        Buffer.from(input.data),
      ],
    );
    if (input.kind === 'auto') await this.pruneAuto(input.boardId);
    return Number(rows[0]!.id);
  }

  /** Newest first. The heavy `data` column is not loaded for the list. */
  async list(boardId: string): Promise<VersionSummary[]> {
    const rows = await this.db.query<SummaryRow>(
      `SELECT v.id, v.label, v.kind, v.created_by, u.display_name AS created_by_name,
              v.object_count, v.created_at
         FROM board_versions v LEFT JOIN users u ON u.id = v.created_by
        WHERE v.board_id = $1 ORDER BY v.id DESC`,
      [boardId],
    );
    return rows.map((row) => ({
      id: Number(row.id),
      label: row.label,
      kind: row.kind,
      createdBy: row.created_by,
      createdByName: row.created_by_name,
      objectCount: row.object_count,
      createdAt: new Date(row.created_at).toISOString(),
    }));
  }

  async getData(boardId: string, versionId: number): Promise<Uint8Array | null> {
    const rows = await this.db.query<{ data: Uint8Array }>(
      'SELECT data FROM board_versions WHERE board_id = $1 AND id = $2',
      [boardId, versionId],
    );
    return rows[0] ? new Uint8Array(rows[0].data) : null;
  }

  private async pruneAuto(boardId: string): Promise<void> {
    await this.db.query(
      `DELETE FROM board_versions
        WHERE board_id = $1 AND kind = 'auto'
          AND id NOT IN (
            SELECT id FROM board_versions WHERE board_id = $1 AND kind = 'auto'
             ORDER BY id DESC LIMIT $2)`,
      [boardId, AUTO_VERSIONS_KEPT],
    );
  }
}
