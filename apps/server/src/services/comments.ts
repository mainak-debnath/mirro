import { AppError } from '../errors.js';
import type { BoardsRepository } from '../repositories/boards.js';
import type {
  CommentRecord,
  CommentsRepository,
  NotificationRecord,
} from '../repositories/comments.js';
import type { BoardAccessService } from './board-access.js';
import { findMentions } from './mentions.js';

const MAX_BODY = 2000;

/**
 * Comments on a board or on one object, with @mentions and notifications.
 *
 * Reading needs board read access, writing needs the commenter role or above, and a
 * comment can be removed by its author or by an owner of the board.
 */
export class CommentService {
  constructor(
    private readonly comments: CommentsRepository,
    private readonly boards: BoardsRepository,
    private readonly access: BoardAccessService,
  ) {}

  async list(userId: string, boardId: string): Promise<CommentRecord[]> {
    const { board } = await this.access.require(userId, boardId, 'board:read');
    return this.comments.list(board.id);
  }

  async add(
    userId: string,
    boardId: string,
    input: { objectId?: string | null; parentId?: string | null; body: string },
  ): Promise<CommentRecord> {
    const { board } = await this.access.require(userId, boardId, 'board:comment');
    const body = input.body.trim();
    if (!body) throw AppError.badRequest('A comment cannot be empty');
    if (body.length > MAX_BODY) throw AppError.badRequest('That comment is too long');

    let objectId = input.objectId || null;
    let parentId: string | null = null;
    let earlier: string[];
    if (input.parentId) {
      // A reply joins the thread of the first comment, and talks about the same object.
      const parent = await this.comments.find(board.id, input.parentId);
      if (!parent) throw AppError.notFound('Comment not found');
      parentId = parent.parentId ?? parent.id;
      objectId = parent.objectId;
      earlier = await this.comments.threadParticipants(parentId);
    } else {
      earlier = await this.comments.participants(board.id, objectId);
    }
    const comment = await this.comments.create({
      boardId: board.id,
      objectId,
      parentId,
      authorId: userId,
      body,
    });

    const members = await this.boards.listMembers(board.id);
    const mentioned = findMentions(body, members).filter((m) => m.userId !== userId);
    const mentionedIds = new Set(mentioned.map((m) => m.userId));
    for (const member of mentioned) {
      await this.comments.addNotification({
        userId: member.userId,
        boardId: board.id,
        commentId: comment.id,
        kind: 'mention',
      });
    }
    // People already in this thread (or talking on this object) hear about it too, unless
    // they were just mentioned (one notification per person is enough).
    for (const participant of earlier) {
      if (participant === userId || mentionedIds.has(participant)) continue;
      await this.comments.addNotification({
        userId: participant,
        boardId: board.id,
        commentId: comment.id,
        kind: 'reply',
      });
    }
    return comment;
  }

  async setResolved(
    userId: string,
    boardId: string,
    commentId: string,
    resolved: boolean,
  ): Promise<void> {
    const { board } = await this.access.require(userId, boardId, 'board:comment');
    const comment = await this.comments.find(board.id, commentId);
    if (!comment) throw AppError.notFound('Comment not found');
    await this.comments.setResolved(comment.id, resolved);
  }

  async remove(userId: string, boardId: string, commentId: string): Promise<void> {
    const { board, role } = await this.access.require(userId, boardId, 'board:comment');
    const comment = await this.comments.find(board.id, commentId);
    if (!comment) throw AppError.notFound('Comment not found');
    if (comment.authorId !== userId && role !== 'owner') throw AppError.forbidden();
    await this.comments.delete(comment.id);
  }

  async notifications(
    userId: string,
  ): Promise<{ notifications: NotificationRecord[]; unread: number }> {
    const notifications = await this.comments.listNotifications(userId);
    return { notifications, unread: notifications.filter((n) => !n.readAt).length };
  }

  markAllRead(userId: string): Promise<void> {
    return this.comments.markRead(userId);
  }
}
