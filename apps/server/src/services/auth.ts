import type { AuthResponse, LoginInput, PublicUser, RegisterInput } from '@mirro/shared';
import { hashPassword, verifyPassword } from '../auth/password.js';
import type { TokenService } from '../auth/tokens.js';
import { AppError } from '../errors.js';
import type { UserRecord, UsersRepository } from '../repositories/users.js';
import { AttemptLimiter } from './attempt-limiter.js';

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
    private readonly limiter = new AttemptLimiter(),
  ) {}

  async register(input: RegisterInput): Promise<AuthResponse> {
    if (await this.users.findByEmail(input.email)) {
      throw AppError.conflict('An account with that email already exists', 'email_taken');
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
        throw AppError.conflict('An account with that email already exists', 'email_taken');
      }
      throw error;
    }

    return { token: await this.tokens.sign(user.id), user: toPublicUser(user) };
  }

  async login(input: LoginInput): Promise<AuthResponse> {
    this.limiter.check(input.email);

    const user = await this.users.findByEmail(input.email);
    // A login for an unknown email costs as much as a real one, so timing says nothing either.
    const hash = user?.passwordHash ?? (await this.getDummyHash());
    const valid = await verifyPassword(input.password, hash);

    // Telling the two failures apart helps real people. The limiter on failed attempts is what
    // stops this from being used to guess passwords.
    if (!user) {
      this.limiter.failed(input.email);
      throw AppError.unauthorized('No account found with that email', 'unknown_email');
    }
    if (!valid) {
      this.limiter.failed(input.email);
      throw AppError.unauthorized('That password is not right', 'wrong_password');
    }

    this.limiter.succeeded(input.email);
    return { token: await this.tokens.sign(user.id), user: toPublicUser(user) };
  }

  private getDummyHash(): Promise<string> {
    this.dummyHash ??= hashPassword('not-a-real-password');
    return this.dummyHash;
  }
}
