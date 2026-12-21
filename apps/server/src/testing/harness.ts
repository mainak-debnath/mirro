import type { FastifyInstance } from 'fastify';
import { buildApp } from '../app.js';
import { loadConfig } from '../config.js';
import { migrate } from '../db/migrate.js';
import type { RoomManagerOptions } from '../realtime/room-manager.js';
import { createPgliteDb } from '../db/pglite.js';

export interface TestUser {
  id: string;
  token: string;
  auth: { authorization: string };
}

/** Registers a user through the real endpoint and returns their id and auth header. */
export async function registerUser(app: FastifyInstance, name: string): Promise<TestUser> {
  const response = await app.inject({
    method: 'POST',
    url: '/api/auth/register',
    payload: { email: `${name}@example.com`, password: 'password-123', displayName: name },
  });
  const { token, user } = response.json();
  return { id: user.id, token, auth: { authorization: `Bearer ${token}` } };
}

/** Boots the whole app against a fresh in-memory database, for integration tests. */
export async function createTestApp(
  env: NodeJS.ProcessEnv = {},
  roomOptions?: RoomManagerOptions,
): Promise<FastifyInstance> {
  const db = await createPgliteDb();
  await migrate(db);
  const config = loadConfig({ NODE_ENV: 'test', ...env });
  return buildApp({ config, db, roomOptions });
}
