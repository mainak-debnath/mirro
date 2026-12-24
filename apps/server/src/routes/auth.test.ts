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
    expect(response.json().error).toEqual({
      code: 'email_taken',
      message: 'An account with that email already exists',
    });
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

  it('says which problem it is: an unknown email, or a wrong password', async () => {
    await register();
    const attempt = (email: string, password: string) =>
      app.inject({ method: 'POST', url: '/api/auth/login', payload: { email, password } });

    const wrongPassword = await attempt('ada@example.com', 'wrong-password');
    expect(wrongPassword.statusCode).toBe(401);
    expect(wrongPassword.json().error).toEqual({
      code: 'wrong_password',
      message: 'That password is not right',
    });

    const unknownEmail = await attempt('nobody@example.com', 'whatever-password');
    expect(unknownEmail.statusCode).toBe(401);
    expect(unknownEmail.json().error).toEqual({
      code: 'unknown_email',
      message: 'No account found with that email',
    });
  });

  it('stops answering after too many wrong passwords, until the right one is not even tried', async () => {
    await register();
    const attempt = (password: string) =>
      app.inject({
        method: 'POST',
        url: '/api/auth/login',
        payload: { email: 'ada@example.com', password },
      });

    for (let i = 0; i < 10; i++) expect((await attempt('wrong-password')).statusCode).toBe(401);

    const blocked = await attempt(credentials.password);
    expect(blocked.statusCode).toBe(429);
    expect(blocked.json().error.code).toBe('too_many_attempts');
    expect(blocked.json().error.message).toMatch(/Try again in \d+ minute/);
  });

  it('forgets earlier mistakes after a correct login', async () => {
    await register();
    const attempt = (password: string) =>
      app.inject({
        method: 'POST',
        url: '/api/auth/login',
        payload: { email: 'ada@example.com', password },
      });

    for (let i = 0; i < 9; i++) await attempt('wrong-password');
    expect((await attempt(credentials.password)).statusCode).toBe(200);
    for (let i = 0; i < 9; i++) expect((await attempt('wrong-password')).statusCode).toBe(401);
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
