import { randomBytes } from 'node:crypto';
import type { Role } from '@mirro/shared';
import { hashPassword } from '../auth/password.js';
import type { TokenService } from '../auth/tokens.js';
import type { BoardsRepository } from '../repositories/boards.js';
import type { UsersRepository } from '../repositories/users.js';
import type { WorkspacesRepository } from '../repositories/workspaces.js';

export interface EvalSession {
  board_id: string;
  owner_token: string;
  editor_token: string;
  commenter_token: string;
  viewer_token: string;
}

const ROLES_IN_ORDER: Role[] = ['owner', 'editor', 'commenter', 'viewer'];

/**
 * Creates a throwaway board with one user per role, for automated testing.
 * Only wired up when EVAL_MODE is on; see routes/eval.ts.
 */
export class EvalSessionService {
  constructor(
    private readonly users: UsersRepository,
    private readonly workspaces: WorkspacesRepository,
    private readonly boards: BoardsRepository,
    private readonly tokens: TokenService,
  ) {}

  async create(): Promise<EvalSession> {
    const run = randomBytes(4).toString('hex');
    // Nobody ever logs in as these users with a password, so it is random and discarded.
    const passwordHash = await hashPassword(randomBytes(16).toString('hex'));

    const created = await Promise.all(
      ROLES_IN_ORDER.map(async (role) => ({
        role,
        user: await this.users.create({
          email: `eval-${role}-${run}@mirro.test`,
          passwordHash,
          displayName: `Eval ${role}`,
        }),
      })),
    );

    const owner = created[0]!.user;
    const workspace = await this.workspaces.create(`Eval ${run}`, owner.id);
    const board = await this.boards.create(workspace.id, `Eval board ${run}`, owner.id);

    for (const { role, user } of created) {
      await this.boards.setMemberRole(board.id, user.id, role);
    }

    const token = (role: Role) => this.tokens.sign(created.find((c) => c.role === role)!.user.id);

    return {
      board_id: board.id,
      owner_token: await token('owner'),
      editor_token: await token('editor'),
      commenter_token: await token('commenter'),
      viewer_token: await token('viewer'),
    };
  }
}
