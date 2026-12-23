import { describe, expect, it } from 'vitest';
import type { BoardComment } from '../../core/models';
import { groupThreads } from './comment-threads';

const comment = (id: string, parentId: string | null = null): BoardComment => ({
  id,
  boardId: 'b',
  objectId: null,
  parentId,
  authorId: 'u',
  authorName: 'Ada',
  body: id,
  createdAt: '2026-12-23T10:00:00.000Z',
  resolvedAt: null,
});

describe('groupThreads', () => {
  it('puts replies under their first comment, keeping the order', () => {
    const threads = groupThreads([
      comment('a'),
      comment('b'),
      comment('a1', 'a'),
      comment('b1', 'b'),
      comment('a2', 'a'),
    ]);
    expect(threads.map((t) => t.first.id)).toEqual(['a', 'b']);
    expect(threads[0]!.replies.map((r) => r.id)).toEqual(['a1', 'a2']);
    expect(threads[1]!.replies.map((r) => r.id)).toEqual(['b1']);
  });

  it('leaves out a reply whose first comment is not there', () => {
    expect(groupThreads([comment('x1', 'x')])).toEqual([]);
  });
});
