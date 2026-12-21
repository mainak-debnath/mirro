import { randomBytes } from 'node:crypto';
import { ROLES, type Role } from '@mirro/shared';
import { AppError } from '../errors.js';
import type { BoardsRepository } from '../repositories/boards.js';
import type {
  ShareLinkRecord,
  ShareLinksRepository,
  ShareRole,
} from '../repositories/share-links.js';
import type { BoardAccessService } from './board-access.js';

/** Lower index means more power: owner(0) > editor(1) > commenter(2) > viewer(3). */
const power = (role: Role) => ROLES.indexOf(role);

export class ShareLinkService {
  constructor(
    private readonly links: ShareLinksRepository,
    private readonly boards: BoardsRepository,
    private readonly access: BoardAccessService,
  ) {}

  async create(userId: string, boardId: string, role: ShareRole): Promise<ShareLinkRecord> {
    const { board } = await this.access.require(userId, boardId, 'board:share');
    // 24 random bytes: unguessable, and safe to put in a URL.
    const token = randomBytes(24).toString('base64url');
    return this.links.create(token, board.id, role, userId);
  }

  async list(userId: string, boardId: string): Promise<ShareLinkRecord[]> {
    const { board } = await this.access.require(userId, boardId, 'board:share');
    return this.links.listByBoard(board.id);
  }

  async revoke(userId: string, boardId: string, token: string): Promise<void> {
    const { board } = await this.access.require(userId, boardId, 'board:share');
    const link = await this.links.findByToken(token);
    if (!link || link.boardId !== board.id) throw AppError.notFound('Share link not found');
    await this.links.revoke(token);
  }

  /**
   * Gives the user the link's role on its board. A link can raise someone's
   * access but never lowers it, so an owner opening a viewer link keeps ownership.
   */
  async join(userId: string, token: string): Promise<{ boardId: string; role: Role }> {
    const link = await this.links.findByToken(token);
    if (!link || link.revokedAt) throw AppError.notFound('This share link is invalid or revoked');

    const board = await this.boards.findById(link.boardId);
    if (!board) throw AppError.notFound('Board not found');

    const current = await this.access.getRole(userId, board);
    if (current && power(current) <= power(link.role)) {
      return { boardId: board.id, role: current };
    }
    await this.boards.setMemberRole(board.id, userId, link.role);
    return { boardId: board.id, role: link.role };
  }
}
