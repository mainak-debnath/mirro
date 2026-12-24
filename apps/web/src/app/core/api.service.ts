import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import type { AiJob, CreateAiJobInput } from '@mirro/shared';
import type {
  AppNotification,
  Board,
  BoardComment,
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
    if (error.status === 0) return 'Cannot reach the server. Check your internet connection.';
    // The free host is asleep or restarting; it answers a few seconds later.
    if ([502, 503, 504].includes(error.status)) {
      return 'The server is waking up. Wait a few seconds and try again.';
    }
    if (error.status === 429) return 'Too many tries. Wait a minute and try again.';
  }
  return 'Something went wrong on our side. Please try again.';
}

/** The machine-readable code the server sent with an error, such as `unknown_email`. */
export function errorCode(error: unknown): string | null {
  if (!(error instanceof HttpErrorResponse)) return null;
  return (error.error as { error?: { code?: string } } | null)?.error?.code ?? null;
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

  createAiJob(boardId: string, input: CreateAiJobInput) {
    return this.http.post<{ job: AiJob }>(`/api/boards/${boardId}/ai/jobs`, input);
  }

  getAiJob(boardId: string, jobId: string) {
    return this.http.get<{ job: AiJob }>(`/api/boards/${boardId}/ai/jobs/${jobId}`);
  }

  /** Whether the server can stream voice to the transcription service. */
  getVoiceInfo(boardId: string) {
    return this.http.get<{ streaming: boolean }>(`/api/boards/${boardId}/voice`);
  }

  getVoiceToken(boardId: string) {
    return this.http.post<{ token: string; speechModel: string }>(
      `/api/boards/${boardId}/voice/token`,
      {},
    );
  }

  listComments(boardId: string) {
    return this.http.get<{ comments: BoardComment[] }>(`/api/boards/${boardId}/comments`);
  }

  addComment(boardId: string, body: string, objectId: string | null, parentId?: string) {
    return this.http.post<{ comment: BoardComment }>(`/api/boards/${boardId}/comments`, {
      body,
      objectId,
      parentId,
    });
  }

  resolveComment(boardId: string, commentId: string, resolved: boolean) {
    return this.http.patch<void>(`/api/boards/${boardId}/comments/${commentId}`, { resolved });
  }

  deleteComment(boardId: string, commentId: string) {
    return this.http.delete<void>(`/api/boards/${boardId}/comments/${commentId}`);
  }

  listNotifications() {
    return this.http.get<{ notifications: AppNotification[]; unread: number }>(
      '/api/notifications',
    );
  }

  markNotificationsRead() {
    return this.http.post<void>('/api/notifications/read', {});
  }

  createShareLink(boardId: string, role: ShareLink['role']) {
    return this.http.post<{ link: ShareLink }>(`/api/boards/${boardId}/share-links`, { role });
  }

  joinShareLink(token: string) {
    return this.http.post<{ boardId: string; role: Role }>(`/api/share/${token}/join`, {});
  }
}
