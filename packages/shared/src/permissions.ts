/**
 * Board roles and the actions each one may perform.
 *
 * This is the single source of truth for authorization. The server checks it on
 * every REST call and on every realtime message; the web client only uses it to
 * decide which controls to show.
 */

export const ROLES = ['owner', 'editor', 'commenter', 'viewer'] as const;
export type Role = (typeof ROLES)[number];

export const ACTIONS = [
  'board:read',
  'board:comment',
  'board:edit',
  'board:restore',
  'board:share',
  'board:delete',
] as const;
export type Action = (typeof ACTIONS)[number];

const GRANTS: Record<Role, readonly Action[]> = {
  viewer: ['board:read'],
  commenter: ['board:read', 'board:comment'],
  editor: ['board:read', 'board:comment', 'board:edit', 'board:restore'],
  owner: [
    'board:read',
    'board:comment',
    'board:edit',
    'board:restore',
    'board:share',
    'board:delete',
  ],
};

export function isRole(value: unknown): value is Role {
  return typeof value === 'string' && (ROLES as readonly string[]).includes(value);
}

export function can(role: Role, action: Action): boolean {
  return GRANTS[role].includes(action);
}
