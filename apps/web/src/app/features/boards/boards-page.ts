import type { OnInit } from '@angular/core';
import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { createBoardSchema, createWorkspaceSchema } from '@mirro/shared';
import { firstValueFrom } from 'rxjs';
import { ApiService, errorMessage } from '../../core/api.service';
import { AuthService } from '../../core/auth.service';
import type { Board, Workspace } from '../../core/models';

/** Home screen: your workspaces, the boards in them, and boards shared with you. */
@Component({
  selector: 'app-boards-page',
  imports: [FormsModule, RouterLink],
  templateUrl: './boards-page.html',
  styleUrl: './boards-page.css',
})
export class BoardsPage implements OnInit {
  private readonly api = inject(ApiService);
  private readonly router = inject(Router);
  readonly auth = inject(AuthService);

  readonly workspaces = signal<Workspace[]>([]);
  readonly selectedId = signal<string | null>(null);
  readonly boards = signal<Board[]>([]);
  readonly sharedWithMe = signal<Board[]>([]);
  readonly error = signal('');
  readonly loading = signal(true);

  readonly selected = computed(() => this.workspaces().find((w) => w.id === this.selectedId()));

  newWorkspaceName = '';
  newBoardTitle = '';
  joinLink = '';

  /** A soft gradient per board so the cards are easy to tell apart. */
  thumbStyle(board: Board): string {
    let hash = 0;
    for (const ch of board.id) hash = (hash * 31 + ch.charCodeAt(0)) % 360;
    return `linear-gradient(135deg, hsl(${hash} 80% 94%), hsl(${(hash + 50) % 360} 85% 90%))`;
  }

  initial(): string {
    return (this.auth.user()?.displayName ?? '?').charAt(0).toUpperCase();
  }

  /** Accepts a full invite URL or just the code at the end of it. */
  async joinWithLink(): Promise<void> {
    const text = this.joinLink.trim();
    const token = /\/join\/([^/?#\s]+)/.exec(text)?.[1] ?? (/^[\w-]{8,}$/.test(text) ? text : '');
    if (!token)
      return this.fail(
        'That does not look like an invite link. Paste the full link you were sent.',
      );
    this.error.set('');
    this.joinLink = '';
    await this.router.navigate(['/join', token]);
  }

  async ngOnInit(): Promise<void> {
    try {
      let { workspaces } = await firstValueFrom(this.api.listWorkspaces());
      if (workspaces.length === 0) {
        // A brand new account gets a starter workspace so there is somewhere to put a board.
        const created = await firstValueFrom(this.api.createWorkspace('Personal'));
        workspaces = [created.workspace];
      }
      this.workspaces.set(workspaces);
      await this.select(workspaces[0]!.id);
      await this.loadShared();
    } catch (error) {
      this.error.set(errorMessage(error));
    } finally {
      this.loading.set(false);
    }
  }

  async select(workspaceId: string): Promise<void> {
    this.selectedId.set(workspaceId);
    this.boards.set((await firstValueFrom(this.api.listWorkspaceBoards(workspaceId))).boards);
  }

  private async loadShared(): Promise<void> {
    const mine = new Set(this.workspaces().map((w) => w.id));
    const all = (await firstValueFrom(this.api.listMyBoards())).boards;
    this.sharedWithMe.set(all.filter((b) => !mine.has(b.workspaceId)));
  }

  async addWorkspace(): Promise<void> {
    const parsed = createWorkspaceSchema.safeParse({ name: this.newWorkspaceName });
    if (!parsed.success) return this.fail(parsed.error.issues[0]?.message);
    try {
      const { workspace } = await firstValueFrom(this.api.createWorkspace(parsed.data.name));
      this.workspaces.update((list) => [...list, workspace]);
      this.newWorkspaceName = '';
      this.error.set('');
      await this.select(workspace.id);
    } catch (error) {
      this.error.set(errorMessage(error));
    }
  }

  async addBoard(): Promise<void> {
    const workspaceId = this.selectedId();
    const parsed = createBoardSchema.safeParse({ title: this.newBoardTitle });
    if (!workspaceId) return;
    if (!parsed.success) return this.fail(parsed.error.issues[0]?.message);
    try {
      const { board } = await firstValueFrom(this.api.createBoard(workspaceId, parsed.data.title));
      this.newBoardTitle = '';
      this.error.set('');
      await this.router.navigate(['/boards', board.id]);
    } catch (error) {
      this.error.set(errorMessage(error));
    }
  }

  private fail(message: string | undefined): void {
    this.error.set(message ?? 'Please check what you entered.');
  }
}
