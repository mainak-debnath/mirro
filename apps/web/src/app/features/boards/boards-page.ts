import { TEMPLATES, templateById } from '../../canvas/templates';
import type { OnInit } from '@angular/core';
import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { createBoardSchema, createWorkspaceSchema } from '@mirro/shared';
import { firstValueFrom } from 'rxjs';
import { ApiService, errorMessage } from '../../core/api.service';
import { AuthService } from '../../core/auth.service';
import { ThemeService } from '../../core/theme.service';
import type { Board, Workspace } from '../../core/models';
import { NotificationBell } from '../notifications/notification-bell';

/** Home screen: your workspaces, the boards in them, and boards shared with you. */
@Component({
  selector: 'app-boards-page',
  imports: [FormsModule, RouterLink, NotificationBell],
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
  newBoardTemplate = '';
  readonly templates = TEMPLATES;
  joinLink = '';

  readonly themeService = inject(ThemeService);

  /** "Good evening", chosen from the clock. */
  greetingLead(): string {
    const hour = new Date().getHours();
    return hour < 5
      ? 'Working late'
      : hour < 12
        ? 'Good morning'
        : hour < 18
          ? 'Good afternoon'
          : 'Good evening';
  }

  firstName(): string {
    return this.auth.user()?.displayName.split(' ')[0] ?? '';
  }

  /** Each board gets its own hue, and three little notes arranged from its id, like a preview. */
  thumbStyle(board: Board): string {
    return `linear-gradient(135deg, hsl(${this.hue(board)} 85% 95%), hsl(${(this.hue(board) + 45) % 360} 90% 91%))`;
  }

  /** Positions for the three preview notes, derived from the board id so they stay stable. */
  notes(board: Board): { left: number; top: number; rotate: number; hue: number }[] {
    const h = this.hue(board);
    return [0, 1, 2].map((i) => {
      const seed = (h * (i + 3) * 7919) % 1000;
      return {
        left: 8 + ((seed * 13) % 62) + i * 6,
        top: 10 + ((seed * 7) % 38),
        rotate: ((seed % 15) - 7) * 1.2,
        hue: [48, 330, 215][i]!,
      };
    });
  }

  private hue(board: Board): number {
    let hash = 0;
    for (const ch of board.id) hash = (hash * 31 + ch.charCodeAt(0)) % 360;
    return hash;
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

  /** Clicking a template tile makes the board straight away; the name box is optional. */
  async createFrom(template: string): Promise<void> {
    this.newBoardTemplate = template;
    await this.addBoard();
  }

  async addBoard(): Promise<void> {
    const workspaceId = this.selectedId();
    if (!workspaceId) return;
    const template = this.newBoardTemplate;
    const title = this.newBoardTitle.trim() || templateById(template)?.name || 'Untitled board';
    const parsed = createBoardSchema.safeParse({ title });
    if (!parsed.success) return this.fail(parsed.error.issues[0]?.message);
    try {
      const { board } = await firstValueFrom(this.api.createBoard(workspaceId, parsed.data.title));
      this.newBoardTitle = '';
      this.newBoardTemplate = '';
      this.error.set('');
      await this.router.navigate(['/boards', board.id], {
        queryParams: template ? { template } : undefined,
      });
    } catch (error) {
      this.error.set(errorMessage(error));
    }
  }

  private fail(message: string | undefined): void {
    this.error.set(message ?? 'Please check what you entered.');
  }
}
