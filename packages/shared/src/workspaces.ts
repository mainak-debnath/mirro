import { z } from 'zod';
import { ROLES } from './permissions.js';

export const createWorkspaceSchema = z.object({
  name: z.string().trim().min(1, 'Name is required').max(80),
});
export type CreateWorkspaceInput = z.infer<typeof createWorkspaceSchema>;

export const createBoardSchema = z.object({
  title: z.string().trim().min(1, 'Title is required').max(120),
});
export type CreateBoardInput = z.infer<typeof createBoardSchema>;

export const setMemberRoleSchema = z.object({
  role: z.enum(ROLES),
});
export type SetMemberRoleInput = z.infer<typeof setMemberRoleSchema>;

export const createShareLinkSchema = z.object({
  /** The role a person gets when they open the link. Owners are never granted by link. */
  role: z.enum(['editor', 'commenter', 'viewer']),
});
export type CreateShareLinkInput = z.infer<typeof createShareLinkSchema>;
