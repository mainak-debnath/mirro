import { isRole, type Role } from '@mirro/shared';
import type { Queryable } from '../db/index.js';

export interface BoardRecord {
  id: string;
  workspaceId: string;
  title: string;
  createdBy: string;
}

export interface BoardMember {
  userId: string;
  displayName: string;
  email: string;
  role: Role;
}

interface BoardRow {
  id: string;
  workspace_id: string;
  title: string;
  created_by: string;
}

const toRecord = (row: BoardRow): BoardRecord => ({
  id: row.id,
  workspaceId: row.workspace_id,
  title: row.title,
  createdBy: row.created_by,
});

/** Data access for boards and their explicit member roles. */
export class BoardsRepository {
  constructor(private readonly db: Queryable) {}

  /** Creates the board and makes its creator the board owner. */
  async create(workspaceId: string, title: string, createdBy: string): Promise<BoardRecord> {
    const rows = await this.db.query<BoardRow>(
      `WITH b AS (
         INSERT INTO boards (workspace_id, title, created_by) VALUES ($1, $2, $3) RETURNING *
       ), member AS (
         INSERT INTO board_members (board_id, user_id, role)
         SELECT id, created_by, 'owner' FROM b
       )
       SELECT * FROM b`,
      [workspaceId, title, createdBy],
    );
    return toRecord(rows[0]!);
  }

  async findById(id: string): Promise<BoardRecord | null> {
    const rows = await this.db.query<BoardRow>('SELECT * FROM boards WHERE id = $1', [id]);
    return rows[0] ? toRecord(rows[0]) : null;
  }

  async listByWorkspace(workspaceId: string): Promise<BoardRecord[]> {
    const rows = await this.db.query<BoardRow>(
      'SELECT * FROM boards WHERE workspace_id = $1 ORDER BY created_at',
      [workspaceId],
    );
    return rows.map(toRecord);
  }

  /** Every board the user can reach: through the workspace or an explicit board role. */
  async listForUser(userId: string): Promise<BoardRecord[]> {
    const rows = await this.db.query<BoardRow>(
      `SELECT DISTINCT b.* FROM boards b
       LEFT JOIN board_members bm ON bm.board_id = b.id AND bm.user_id = $1
       LEFT JOIN workspace_members wm ON wm.workspace_id = b.workspace_id AND wm.user_id = $1
       WHERE bm.user_id IS NOT NULL OR wm.user_id IS NOT NULL
       ORDER BY b.created_at`,
      [userId],
    );
    return rows.map(toRecord);
  }

  async rename(id: string, title: string): Promise<void> {
    await this.db.query('UPDATE boards SET title = $2 WHERE id = $1', [id, title]);
  }

  async delete(id: string): Promise<void> {
    await this.db.query('DELETE FROM boards WHERE id = $1', [id]);
  }

  async getMemberRole(boardId: string, userId: string): Promise<Role | null> {
    const rows = await this.db.query<{ role: string }>(
      'SELECT role FROM board_members WHERE board_id = $1 AND user_id = $2',
      [boardId, userId],
    );
    const role = rows[0]?.role;
    return isRole(role) ? role : null;
  }

  async setMemberRole(boardId: string, userId: string, role: Role): Promise<void> {
    await this.db.query(
      `INSERT INTO board_members (board_id, user_id, role) VALUES ($1, $2, $3)
       ON CONFLICT (board_id, user_id) DO UPDATE SET role = EXCLUDED.role`,
      [boardId, userId, role],
    );
  }

  async listMembers(boardId: string): Promise<BoardMember[]> {
    const rows = await this.db.query<{
      user_id: string;
      display_name: string;
      email: string;
      role: string;
    }>(
      `SELECT m.user_id, u.display_name, u.email, m.role
       FROM board_members m JOIN users u ON u.id = m.user_id
       WHERE m.board_id = $1 ORDER BY u.display_name`,
      [boardId],
    );
    return rows.flatMap((r) =>
      isRole(r.role)
        ? [{ userId: r.user_id, displayName: r.display_name, email: r.email, role: r.role }]
        : [],
    );
  }
}
