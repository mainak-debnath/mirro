import type { Queryable } from '../db/index.js';

export type ShareRole = 'editor' | 'commenter' | 'viewer';

export interface ShareLinkRecord {
  token: string;
  boardId: string;
  role: ShareRole;
  createdAt: Date;
  revokedAt: Date | null;
}

interface ShareLinkRow {
  token: string;
  board_id: string;
  role: ShareRole;
  created_at: Date;
  revoked_at: Date | null;
}

const toRecord = (row: ShareLinkRow): ShareLinkRecord => ({
  token: row.token,
  boardId: row.board_id,
  role: row.role,
  createdAt: row.created_at,
  revokedAt: row.revoked_at,
});

/** Data access for share links. */
export class ShareLinksRepository {
  constructor(private readonly db: Queryable) {}

  async create(
    token: string,
    boardId: string,
    role: ShareRole,
    createdBy: string,
  ): Promise<ShareLinkRecord> {
    const rows = await this.db.query<ShareLinkRow>(
      `INSERT INTO share_links (token, board_id, role, created_by)
       VALUES ($1, $2, $3, $4) RETURNING *`,
      [token, boardId, role, createdBy],
    );
    return toRecord(rows[0]!);
  }

  async findByToken(token: string): Promise<ShareLinkRecord | null> {
    const rows = await this.db.query<ShareLinkRow>('SELECT * FROM share_links WHERE token = $1', [
      token,
    ]);
    return rows[0] ? toRecord(rows[0]) : null;
  }

  async listByBoard(boardId: string): Promise<ShareLinkRecord[]> {
    const rows = await this.db.query<ShareLinkRow>(
      'SELECT * FROM share_links WHERE board_id = $1 ORDER BY created_at DESC',
      [boardId],
    );
    return rows.map(toRecord);
  }

  async revoke(token: string): Promise<void> {
    await this.db.query('UPDATE share_links SET revoked_at = now() WHERE token = $1', [token]);
  }
}
