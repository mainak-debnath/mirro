import { can, type Action, type Role } from '@mirro/shared';
import { AppError } from '../errors.js';
import type { BoardRecord, BoardsRepository } from '../repositories/boards.js';
import type { WorkspacesRepository } from '../repositories/workspaces.js';

export interface BoardAccess {
  board: BoardRecord;
  role: Role;
}

/**
 * The single place that decides what a user may do on a board.
 *
 * A user's effective role is their explicit board role if they have one,
 * otherwise the role they hold in the board's workspace, otherwise none.
 * Every REST route and the realtime socket call `require`, so there is exactly
 * one implementation of "can this user do this" to audit.
 */
export class BoardAccessService {
  constructor(
    private readonly boards: BoardsRepository,
    private readonly workspaces: WorkspacesRepository,
  ) {}

  async getRole(userId: string, board: BoardRecord): Promise<Role | null> {
    // Asked together (one network round trip instead of two); the explicit board role still wins.
    const [explicit, inherited] = await Promise.all([
      this.boards.getMemberRole(board.id, userId),
      this.workspaces.getMemberRole(board.workspaceId, userId),
    ]);
    return explicit ?? inherited;
  }

  /**
   * Returns the board and the user's role if they may perform `action`.
   * Users with no access at all get 404 (so board ids cannot be probed);
   * users with access but too little power get 403.
   */
  async require(userId: string, boardId: string, action: Action): Promise<BoardAccess> {
    const board = isUuid(boardId) ? await this.boards.findById(boardId) : null;
    const role = board ? await this.getRole(userId, board) : null;
    if (!board || !role) throw AppError.notFound('Board not found');
    if (!can(role, action)) throw AppError.forbidden();
    return { board, role };
  }
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isUuid = (value: string) => UUID.test(value);
