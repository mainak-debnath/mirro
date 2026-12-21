import { jwtVerify, SignJWT } from 'jose';

/**
 * Access tokens are signed JWTs (HS256). The server keeps no session state: a
 * token is valid if its signature checks out and it has not expired. The only
 * claim we rely on is `sub`, the user id; roles are always looked up fresh from
 * the database so a role change takes effect immediately.
 */
const ISSUER = 'mirro';
const ALGORITHM = 'HS256';
export const TOKEN_TTL = '7d';

export interface TokenService {
  sign(userId: string): Promise<string>;
  /** Returns the user id, or null for any invalid, expired or tampered token. */
  verify(token: string): Promise<string | null>;
}

export function createTokenService(secret: string): TokenService {
  const key = new TextEncoder().encode(secret);

  return {
    sign(userId) {
      return new SignJWT({})
        .setProtectedHeader({ alg: ALGORITHM })
        .setSubject(userId)
        .setIssuer(ISSUER)
        .setIssuedAt()
        .setExpirationTime(TOKEN_TTL)
        .sign(key);
    },

    async verify(token) {
      try {
        const { payload } = await jwtVerify(token, key, {
          issuer: ISSUER,
          algorithms: [ALGORITHM],
        });
        return payload.sub ?? null;
      } catch {
        return null;
      }
    },
  };
}
