import type { FastifyInstance } from 'fastify';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createTestApp } from '../testing/harness.js';

let app: FastifyInstance;

const credentials = {
  email: 'ada@example.com',
  password: 'correct-horse-battery',
  displayName: 'Ada',
};

const register = (body: object = credentials) =>
  app.inject({ method: 'POST', url: '/api/auth/register', payload: body });

beforeEach(async () => {
  app = await createTestApp();
});

afterEach(async () => {
  await app.close();
});

describe('POST /api/auth/register', () => {
  it('creates an account and returns a token without the password hash', async () => {
    const response = await register();
    expect(response.statusCode).toBe(201);
    const body = response.json();
    expect(body.token).toEqual(expect.any(String));
    expect(body.user).toEqual({
      id: expect.any(String),
      email: 'ada@example.com',
      displayName: 'Ada',
    });
    expect(JSON.stringify(body)).not.toContain('password');
  });

  it('rejects a duplicate email regardless of case', async () => {
    await register();
    const response = await register({ ...credentials, email: 'ADA@example.com' });
    expect(response.statusCode).toBe(409);
  });

  it('rejects invalid input with a 400', async () => {
    const response = await register({ email: 'nope', password: 'short', displayName: '' });
    expect(response.statusCode).toBe(400);
    expect(response.json().error.code).toBe('validation_failed');
  });
});

describe('POST /api/auth/login', () => {
  it('returns a token for the right password', async () => {
    await register();
    const response = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { email: 'Ada@Example.com', password: credentials.password },
    });
    expect(response.statusCode).toBe(200);
    expect(response.json().token).toEqual(expect.any(String));
  });

  it('gives the same 401 for a wrong password and an unknown email', async () => {
    await register();
    const attempt = (email: string, password: string) =>
      app.inject({ method: 'POST', url: '/api/auth/login', payload: { email, password } });

    const wrongPassword = await attempt('ada@example.com', 'wrong-password');
    const unknownEmail = await attempt('nobody@example.com', 'whatever-password');
    expect(wrongPassword.statusCode).toBe(401);
    expect(unknownEmail.statusCode).toBe(401);
    expect(wrongPassword.json()).toEqual(unknownEmail.json());
  });
});

describe('GET /api/auth/me', () => {
  it('returns the current user for a valid token', async () => {
    const { token } = (await register()).json();
    const response = await app.inject({
      method: 'GET',
      url: '/api/auth/me',
      headers: { authorization: `Bearer ${token}` },
    });
    expect(response.statusCode).toBe(200);
    expect(response.json().user.email).toBe('ada@example.com');
  });

  it('rejects missing and invalid tokens with 401', async () => {
    expect((await app.inject({ method: 'GET', url: '/api/auth/me' })).statusCode).toBe(401);
    const bad = await app.inject({
      method: 'GET',
      url: '/api/auth/me',
      headers: { authorization: 'Bearer not-a-real-token' },
    });
    expect(bad.statusCode).toBe(401);
  });
});
