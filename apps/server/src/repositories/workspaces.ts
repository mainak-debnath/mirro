import { isRole, type Role } from '@mirro/shared';
import type { Queryable } from '../db/index.js';

export interface WorkspaceRecord {
  id: string;
  name: string;
  ownerId: string;
}

interface WorkspaceRow {
  id: string;
  name: string;
  owner_id: string;
}

const toRecord = (row: WorkspaceRow): WorkspaceRecord => ({
  id: row.id,
  name: row.name,
  ownerId: row.owner_id,
});

/** Data access for workspaces and their members. */
export class WorkspacesRepository {
  constructor(private readonly db: Queryable) {}

  /** Creates the workspace and makes its creator the owner, in one statement. */
  async create(name: string, ownerId: string): Promise<WorkspaceRecord> {
    const rows = await this.db.query<WorkspaceRow>(
      `WITH ws AS (
         INSERT INTO workspaces (name, owner_id) VALUES ($1, $2) RETURNING *
       ), member AS (
         INSERT INTO workspace_members (workspace_id, user_id, role)
         SELECT id, owner_id, 'owner' FROM ws
       )
       SELECT * FROM ws`,
      [name, ownerId],
    );
    return toRecord(rows[0]!);
  }

  async findById(id: string): Promise<WorkspaceRecord | null> {
    const rows = await this.db.query<WorkspaceRow>('SELECT * FROM workspaces WHERE id = $1', [id]);
    return rows[0] ? toRecord(rows[0]) : null;
  }

  async listForUser(userId: string): Promise<WorkspaceRecord[]> {
    const rows = await this.db.query<WorkspaceRow>(
      `SELECT w.* FROM workspaces w
       JOIN workspace_members m ON m.workspace_id = w.id
       WHERE m.user_id = $1
       ORDER BY w.created_at`,
      [userId],
    );
    return rows.map(toRecord);
  }

  async getMemberRole(workspaceId: string, userId: string): Promise<Role | null> {
    const rows = await this.db.query<{ role: string }>(
      'SELECT role FROM workspace_members WHERE workspace_id = $1 AND user_id = $2',
      [workspaceId, userId],
    );
    const role = rows[0]?.role;
    return isRole(role) ? role : null;
  }

  async setMemberRole(workspaceId: string, userId: string, role: Role): Promise<void> {
    await this.db.query(
      `INSERT INTO workspace_members (workspace_id, user_id, role) VALUES ($1, $2, $3)
       ON CONFLICT (workspace_id, user_id) DO UPDATE SET role = EXCLUDED.role`,
      [workspaceId, userId, role],
    );
  }
}
