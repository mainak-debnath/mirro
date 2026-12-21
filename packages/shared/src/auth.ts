import { z } from 'zod';

/**
 * Request and response shapes for authentication. The web client validates forms
 * with the same schemas the server uses, so the two cannot disagree about what a
 * valid email or password is.
 */
const email = z.string().trim().toLowerCase().max(254).pipe(z.email());
const password = z.string().min(8, 'Password must be at least 8 characters').max(128);

export const registerSchema = z.object({
  email,
  password,
  displayName: z.string().trim().min(1, 'Name is required').max(60),
});
export type RegisterInput = z.infer<typeof registerSchema>;

export const loginSchema = z.object({
  email,
  password: z.string().min(1).max(128),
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
