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

describe('form messages', () => {
  const first = (result: { success: boolean; error?: { issues: { message: string }[] } }) =>
    result.error?.issues[0]?.message;

  it('says what to fix, in words', () => {
    const blank = { email: '', password: '', displayName: '' };
    expect(first(registerSchema.safeParse(blank))).toBe('Enter your email');
    expect(first(registerSchema.safeParse({ ...blank, email: 'nope' }))).toBe(
      'Enter a valid email address, like you@example.com',
    );
    expect(first(registerSchema.safeParse({ ...blank, email: 'a@b.co' }))).toBe(
      'Choose a password',
    );
    expect(first(registerSchema.safeParse({ ...blank, email: 'a@b.co', password: 'short' }))).toBe(
      'Password must be at least 8 characters',
    );
    expect(
      first(
        registerSchema.safeParse({ email: 'a@b.co', password: 'longenough', displayName: ' ' }),
      ),
    ).toBe('Enter your name');
    expect(first(loginSchema.safeParse({ email: 'a@b.co', password: '' }))).toBe(
      'Enter your password',
    );
  });
});
