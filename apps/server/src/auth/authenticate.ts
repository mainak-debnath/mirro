import type { PublicUser } from '@mirro/shared';
import type { FastifyRequest } from 'fastify';
import { AppError } from '../errors.js';
import type { UsersRepository } from '../repositories/users.js';
import { toPublicUser } from '../services/auth.js';
import type { TokenService } from './tokens.js';

declare module 'fastify' {
  interface FastifyRequest {
    /** Set by `authenticate`; null on routes that did not require it. */
    user: PublicUser | null;
  }
}

export function extractBearerToken(header: string | undefined): string | null {
  const match = header?.match(/^Bearer\s+(.+)$/i);
  return match?.[1] ?? null;
}

/**
 * Builds the `preHandler` that protects a route. It turns the bearer token into
 * a user and rejects the request with 401 if that is not possible. The user is
 * loaded from the database, so a deleted account stops working at once.
 */
export function createAuthenticate(users: UsersRepository, tokens: TokenService) {
  return async function authenticate(request: FastifyRequest): Promise<void> {
    const token = extractBearerToken(request.headers.authorization);
    const userId = token ? await tokens.verify(token) : null;
    const user = userId ? await users.findById(userId) : null;
    if (!user) throw AppError.unauthorized();
    request.user = toPublicUser(user);
  };
}
