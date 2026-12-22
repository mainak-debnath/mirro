import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import type {
  Board,
  BoardMember,
  BoardVersion,
  ShareLink,
  Workspace,
  AuthResponse,
  PublicUser,
  Role,
} from './models';

/** Pulls the server's `{ error: { message } }` text out of a failed request. */
export function errorMessage(error: unknown): string {
  if (error instanceof HttpErrorResponse) {
    const message = (error.error as { error?: { message?: string } } | null)?.error?.message;
    if (message) return message;
    if (error.status === 0) return 'Cannot reach the server. Check your connection.';
  }
  return 'Something went wrong. Please try again.';
}

/** Thin typed wrapper over the REST API. Components never build URLs themselves. */
@Injectable({ providedIn: 'root' })
export class ApiService {
  private readonly http = inject(HttpClient);

  register(body: { email: string; password: string; displayName: string }) {
    return this.http.post<AuthResponse>('/api/auth/register', body);
  }

  login(body: { email: string; password: string }) {
    return this.http.post<AuthResponse>('/api/auth/login', body);
  }

  me() {
    return this.http.get<{ user: PublicUser }>('/api/auth/me');
  }

  listWorkspaces() {
    return this.http.get<{ workspaces: Workspace[] }>('/api/workspaces');
  }

  createWorkspace(name: string) {
    return this.http.post<{ workspace: Workspace }>('/api/workspaces', { name });
  }

  listWorkspaceBoards(workspaceId: string) {
    return this.http.get<{ boards: Board[] }>(`/api/workspaces/${workspaceId}/boards`);
  }

  createBoard(workspaceId: string, title: string) {
    return this.http.post<{ board: Board }>(`/api/workspaces/${workspaceId}/boards`, { title });
  }

  listMyBoards() {
    return this.http.get<{ boards: Board[] }>('/api/boards');
  }

  getBoard(boardId: string) {
    return this.http.get<{ board: Board; role: Role }>(`/api/boards/${boardId}`);
  }

  renameBoard(boardId: string, title: string) {
    return this.http.patch<{ board: Board }>(`/api/boards/${boardId}`, { title });
  }

  deleteBoard(boardId: string) {
    return this.http.delete<void>(`/api/boards/${boardId}`);
  }

  listMembers(boardId: string) {
    return this.http.get<{ members: BoardMember[] }>(`/api/boards/${boardId}/members`);
  }

  setMemberRole(boardId: string, userId: string, role: Role) {
    return this.http.put<void>(`/api/boards/${boardId}/members/${userId}`, { role });
  }

  listVersions(boardId: string) {
    return this.http.get<{ versions: BoardVersion[] }>(`/api/boards/${boardId}/versions`);
  }

  saveVersion(boardId: string, label: string) {
    return this.http.post<{ id: number }>(`/api/boards/${boardId}/versions`, { label });
  }

  restoreVersion(boardId: string, versionId: number) {
    return this.http.post<void>(`/api/boards/${boardId}/versions/${versionId}/restore`, {});
  }

  createShareLink(boardId: string, role: ShareLink['role']) {
    return this.http.post<{ link: ShareLink }>(`/api/boards/${boardId}/share-links`, { role });
  }

  joinShareLink(token: string) {
    return this.http.post<{ boardId: string; role: Role }>(`/api/share/${token}/join`, {});
  }
}
