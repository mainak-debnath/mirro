import type { BoardComment } from '../../core/models';

export interface CommentThread {
  first: BoardComment;
  replies: BoardComment[];
}

/**
 * Puts each reply under the first comment it belongs to. Both lists keep the order they
 * came in, which is oldest first. A reply whose first comment is not in the list is left out.
 */
export function groupThreads(comments: readonly BoardComment[]): CommentThread[] {
  const threads = new Map<string, CommentThread>();
  for (const comment of comments) {
    if (!comment.parentId) threads.set(comment.id, { first: comment, replies: [] });
  }
  for (const comment of comments) {
    if (comment.parentId) threads.get(comment.parentId)?.replies.push(comment);
  }
  return [...threads.values()];
}
