import type { PublicUser, Role } from '@mirro/shared';

export type { PublicUser, Role };

export interface Workspace {
  id: string;
  name: string;
  ownerId: string;
}

export interface Board {
  id: string;
  workspaceId: string;
  title: string;
  createdBy: string;
}

export interface BoardMember {
  userId: string;
  displayName: string;
  email: string;
  role: Role;
}

export interface ShareLink {
  token: string;
  boardId: string;
  role: 'editor' | 'commenter' | 'viewer';
  revokedAt: string | null;
}

export interface AuthResponse {
  token: string;
  user: PublicUser;
}

export interface BoardVersion {
  id: number;
  label: string;
  kind: 'manual' | 'auto';
  createdByName: string | null;
  objectCount: number;
  createdAt: string;
}

export interface BoardComment {
  id: string;
  boardId: string;
  objectId: string | null;
  /** The first comment of the thread this replies to; null for a first comment. */
  parentId: string | null;
  authorId: string;
  authorName: string;
  body: string;
  createdAt: string;
  resolvedAt: string | null;
}

export interface AppNotification {
  id: string;
  kind: 'mention' | 'reply';
  boardId: string;
  boardTitle: string;
  commentId: string;
  objectId: string | null;
  actorName: string;
  snippet: string;
  createdAt: string;
  readAt: string | null;
}
