import type { Role } from '@mirro/shared';
import { AppError } from '../errors.js';
import type { BoardMember, BoardRecord, BoardsRepository } from '../repositories/boards.js';
import type { UsersRepository } from '../repositories/users.js';
import type { BoardAccessService } from './board-access.js';

/** Business rules for working with an existing board. Each method checks permissions first. */
export class BoardService {
  constructor(
    private readonly boards: BoardsRepository,
    private readonly users: UsersRepository,
    private readonly access: BoardAccessService,
  ) {}

  listForUser(userId: string): Promise<BoardRecord[]> {
    return this.boards.listForUser(userId);
  }

  async get(userId: string, boardId: string): Promise<{ board: BoardRecord; role: Role }> {
    return this.access.require(userId, boardId, 'board:read');
  }

  async rename(userId: string, boardId: string, title: string): Promise<BoardRecord> {
    const { board } = await this.access.require(userId, boardId, 'board:edit');
    await this.boards.rename(board.id, title);
    return { ...board, title };
  }

  async delete(userId: string, boardId: string): Promise<void> {
    const { board } = await this.access.require(userId, boardId, 'board:delete');
    await this.boards.delete(board.id);
  }

  async listMembers(userId: string, boardId: string): Promise<BoardMember[]> {
    const { board } = await this.access.require(userId, boardId, 'board:read');
    return this.boards.listMembers(board.id);
  }

  async setMemberRole(
    actingUserId: string,
    boardId: string,
    targetUserId: string,
    role: Role,
  ): Promise<void> {
    const { board } = await this.access.require(actingUserId, boardId, 'board:share');
    if (!(await this.users.findById(targetUserId))) throw AppError.notFound('User not found');

    // Never leave a board without an owner.
    const current = await this.boards.getMemberRole(board.id, targetUserId);
    if (current === 'owner' && role !== 'owner') {
      const owners = (await this.boards.listMembers(board.id)).filter((m) => m.role === 'owner');
      if (owners.length <= 1) throw AppError.conflict('A board needs at least one owner');
    }
    await this.boards.setMemberRole(board.id, targetUserId, role);
  }
}
