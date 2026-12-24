import { z } from 'zod';

/**
 * Request and response shapes for authentication. The web client validates forms
 * with the same schemas the server uses, so the two cannot disagree about what a
 * valid email or password is.
 */
const email = z
  .string()
  .trim()
  .toLowerCase()
  .min(1, 'Enter your email')
  .max(254, 'That email is too long')
  .pipe(z.email('Enter a valid email address, like you@example.com'));
const password = z
  .string()
  .min(1, 'Choose a password')
  .min(8, 'Password must be at least 8 characters')
  .max(128, 'Password can be at most 128 characters');

export const registerSchema = z.object({
  email,
  password,
  displayName: z
    .string()
    .trim()
    .min(1, 'Enter your name')
    .max(60, 'Name can be at most 60 characters'),
});
export type RegisterInput = z.infer<typeof registerSchema>;

export const loginSchema = z.object({
  email,
  password: z
    .string()
    .min(1, 'Enter your password')
    .max(128, 'Password can be at most 128 characters'),
});
export type LoginInput = z.infer<typeof loginSchema>;

/** The public view of a user: never includes the password hash. */
export interface PublicUser {
  id: string;
  email: string;
  displayName: string;
}

export interface AuthResponse {
  token: string;
  user: PublicUser;
}
