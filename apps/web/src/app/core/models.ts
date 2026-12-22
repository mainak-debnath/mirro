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
