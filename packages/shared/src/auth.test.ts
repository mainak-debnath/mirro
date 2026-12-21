import { describe, expect, it } from 'vitest';
import { loginSchema, registerSchema } from './auth.js';

describe('registerSchema', () => {
  it('normalises the email and trims the name', () => {
    const parsed = registerSchema.parse({
      email: '  Ada@Example.COM ',
      password: 'longenough',
      displayName: '  Ada  ',
    });
    expect(parsed.email).toBe('ada@example.com');
    expect(parsed.displayName).toBe('Ada');
  });

  it('rejects short passwords and bad emails', () => {
    expect(
      registerSchema.safeParse({ email: 'a@b.co', password: 'short', displayName: 'A' }).success,
    ).toBe(false);
    expect(
      registerSchema.safeParse({ email: 'nope', password: 'longenough', displayName: 'A' }).success,
    ).toBe(false);
  });
});

describe('loginSchema', () => {
  it('does not enforce password length rules on login', () => {
    expect(loginSchema.safeParse({ email: 'a@b.co', password: 'x' }).success).toBe(true);
  });
});
