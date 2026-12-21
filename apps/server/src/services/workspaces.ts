import { can } from '@mirro/shared';
import { AppError } from '../errors.js';
import type { BoardRecord, BoardsRepository } from '../repositories/boards.js';
import type { WorkspaceRecord, WorkspacesRepository } from '../repositories/workspaces.js';

/** Business rules for workspaces and for creating boards inside them. */
export class WorkspaceService {
  constructor(
    private readonly workspaces: WorkspacesRepository,
    private readonly boards: BoardsRepository,
  ) {}

  create(userId: string, name: string): Promise<WorkspaceRecord> {
    return this.workspaces.create(name, userId);
  }

  list(userId: string): Promise<WorkspaceRecord[]> {
    return this.workspaces.listForUser(userId);
  }

  async listBoards(userId: string, workspaceId: string): Promise<BoardRecord[]> {
    await this.requireMembership(userId, workspaceId);
    return this.boards.listByWorkspace(workspaceId);
  }

  async createBoard(userId: string, workspaceId: string, title: string): Promise<BoardRecord> {
    const role = await this.requireMembership(userId, workspaceId);
    if (!can(role, 'board:edit')) throw AppError.forbidden();
    return this.boards.create(workspaceId, title, userId);
  }

  /** Non-members get 404 so workspace ids cannot be probed. */
  private async requireMembership(userId: string, workspaceId: string) {
    const role = isUuid(workspaceId)
      ? await this.workspaces.getMemberRole(workspaceId, userId)
      : null;
    if (!role) throw AppError.notFound('Workspace not found');
    return role;
  }
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const isUuid = (value: string) => UUID.test(value);
