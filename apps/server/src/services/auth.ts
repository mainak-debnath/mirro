import type { AuthResponse, LoginInput, PublicUser, RegisterInput } from '@mirro/shared';
import { hashPassword, verifyPassword } from '../auth/password.js';
import type { TokenService } from '../auth/tokens.js';
import { AppError } from '../errors.js';
import type { UserRecord, UsersRepository } from '../repositories/users.js';

const POSTGRES_UNIQUE_VIOLATION = '23505';

export const toPublicUser = (user: UserRecord): PublicUser => ({
  id: user.id,
  email: user.email,
  displayName: user.displayName,
});

/** Business rules for accounts: who may register, who may log in. */
export class AuthService {
  /** Hashed once so a login for an unknown email costs as much as a real one. */
  private dummyHash: Promise<string> | null = null;

  constructor(
    private readonly users: UsersRepository,
    private readonly tokens: TokenService,
  ) {}

  async register(input: RegisterInput): Promise<AuthResponse> {
    if (await this.users.findByEmail(input.email)) {
      throw AppError.conflict('An account with that email already exists');
    }

    const passwordHash = await hashPassword(input.password);
    let user: UserRecord;
    try {
      user = await this.users.create({
        email: input.email,
        passwordHash,
        displayName: input.displayName,
      });
    } catch (error) {
      // Two simultaneous sign-ups can both pass the check above; the unique
      // index is the real guard, so translate its failure into the same error.
      if ((error as { code?: string }).code === POSTGRES_UNIQUE_VIOLATION) {
        throw AppError.conflict('An account with that email already exists');
      }
      throw error;
    }

    return { token: await this.tokens.sign(user.id), user: toPublicUser(user) };
  }

  async login(input: LoginInput): Promise<AuthResponse> {
    const user = await this.users.findByEmail(input.email);
    const hash = user?.passwordHash ?? (await this.getDummyHash());
    const valid = await verifyPassword(input.password, hash);

    // One message for both failures, so the API does not reveal which emails exist.
    if (!user || !valid) throw AppError.unauthorized('Invalid email or password');

    return { token: await this.tokens.sign(user.id), user: toPublicUser(user) };
  }

  private getDummyHash(): Promise<string> {
    this.dummyHash ??= hashPassword('not-a-real-password');
    return this.dummyHash;
  }
}
