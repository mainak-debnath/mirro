import type { Db } from '../db/index.js';

export interface CommentRecord {
  id: string;
  boardId: string;
  objectId: string | null;
  /** The first comment of the thread this is a reply to; null for a first comment. */
  parentId: string | null;
  authorId: string;
  authorName: string;
  body: string;
  createdAt: string;
  resolvedAt: string | null;
}

export type NotificationKind = 'mention' | 'reply';

export interface NotificationRecord {
  id: string;
  kind: NotificationKind;
  boardId: string;
  boardTitle: string;
  commentId: string;
  objectId: string | null;
  actorName: string;
  snippet: string;
  createdAt: string;
  readAt: string | null;
}

interface CommentRow {
  id: string;
  board_id: string;
  object_id: string | null;
  parent_id: string | null;
  author_id: string;
  author_name: string;
  body: string;
  created_at: Date | string;
  resolved_at: Date | string | null;
}

const iso = (value: Date | string) => new Date(value).toISOString();

const toComment = (row: CommentRow): CommentRecord => ({
  id: row.id,
  boardId: row.board_id,
  objectId: row.object_id,
  parentId: row.parent_id,
  authorId: row.author_id,
  authorName: row.author_name,
  body: row.body,
  createdAt: iso(row.created_at),
  resolvedAt: row.resolved_at ? iso(row.resolved_at) : null,
});

const COMMENT_SELECT = `SELECT c.id, c.board_id, c.object_id, c.parent_id, c.author_id, u.display_name AS author_name,
       c.body, c.created_at, c.resolved_at
  FROM comments c JOIN users u ON u.id = c.author_id`;

export class CommentsRepository {
  constructor(private readonly db: Db) {}

  async create(input: {
    boardId: string;
    objectId: string | null;
    parentId?: string | null;
    authorId: string;
    body: string;
  }): Promise<CommentRecord> {
    const rows = await this.db.query<{ id: string }>(
      `INSERT INTO comments (board_id, object_id, parent_id, author_id, body)
       VALUES ($1, $2, $3, $4, $5) RETURNING id`,
      [input.boardId, input.objectId, input.parentId ?? null, input.authorId, input.body],
    );
    return (await this.find(input.boardId, rows[0]!.id))!;
  }

  async find(boardId: string, commentId: string): Promise<CommentRecord | null> {
    const rows = await this.db.query<CommentRow>(
      `${COMMENT_SELECT} WHERE c.board_id = $1 AND c.id = $2`,
      [boardId, commentId],
    );
    return rows[0] ? toComment(rows[0]) : null;
  }

  async list(boardId: string): Promise<CommentRecord[]> {
    const rows = await this.db.query<CommentRow>(
      `${COMMENT_SELECT} WHERE c.board_id = $1 ORDER BY c.created_at, c.id`,
      [boardId],
    );
    return rows.map(toComment);
  }

  async setResolved(commentId: string, resolved: boolean): Promise<void> {
    await this.db.query('UPDATE comments SET resolved_at = $2 WHERE id = $1', [
      commentId,
      resolved ? new Date() : null,
    ]);
  }

  async delete(commentId: string): Promise<void> {
    await this.db.query('DELETE FROM comments WHERE id = $1', [commentId]);
  }

  /** Everyone who has already commented on this object (used to notify replies). */
  async participants(boardId: string, objectId: string | null): Promise<string[]> {
    const rows = await this.db.query<{ author_id: string }>(
      `SELECT DISTINCT author_id FROM comments
        WHERE board_id = $1 AND object_id IS NOT DISTINCT FROM $2`,
      [boardId, objectId],
    );
    return rows.map((r) => r.author_id);
  }

  /** The author of a thread's first comment and everyone who has replied to it. */
  async threadParticipants(rootId: string): Promise<string[]> {
    const rows = await this.db.query<{ author_id: string }>(
      'SELECT DISTINCT author_id FROM comments WHERE id = $1 OR parent_id = $1',
      [rootId],
    );
    return rows.map((r) => r.author_id);
  }

  async addNotification(input: {
    userId: string;
    boardId: string;
    commentId: string;
    kind: NotificationKind;
  }): Promise<void> {
    await this.db.query(
      'INSERT INTO notifications (user_id, board_id, comment_id, kind) VALUES ($1, $2, $3, $4)',
      [input.userId, input.boardId, input.commentId, input.kind],
    );
  }

  async listNotifications(userId: string, limit = 50): Promise<NotificationRecord[]> {
    const rows = await this.db.query<{
      id: string;
      kind: NotificationKind;
      board_id: string;
      board_title: string;
      comment_id: string;
      object_id: string | null;
      actor_name: string;
      body: string;
      created_at: Date | string;
      read_at: Date | string | null;
    }>(
      `SELECT n.id, n.kind, n.board_id, b.title AS board_title, n.comment_id, c.object_id,
              u.display_name AS actor_name, c.body, n.created_at, n.read_at
         FROM notifications n
         JOIN boards b ON b.id = n.board_id
         JOIN comments c ON c.id = n.comment_id
         JOIN users u ON u.id = c.author_id
        WHERE n.user_id = $1 ORDER BY n.created_at DESC, n.id LIMIT $2`,
      [userId, limit],
    );
    return rows.map((r) => ({
      id: r.id,
      kind: r.kind,
      boardId: r.board_id,
      boardTitle: r.board_title,
      commentId: r.comment_id,
      objectId: r.object_id,
      actorName: r.actor_name,
      snippet: r.body.length > 120 ? `${r.body.slice(0, 117)}...` : r.body,
      createdAt: iso(r.created_at),
      readAt: r.read_at ? iso(r.read_at) : null,
    }));
  }

  async markRead(userId: string): Promise<void> {
    await this.db.query(
      'UPDATE notifications SET read_at = now() WHERE user_id = $1 AND read_at IS NULL',
      [userId],
    );
  }
}
