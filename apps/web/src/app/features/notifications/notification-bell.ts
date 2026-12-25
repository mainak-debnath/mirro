import { DatePipe } from '@angular/common';
import { Component, inject, output, signal } from '@angular/core';
import type { OnDestroy, OnInit } from '@angular/core';
import { Router } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { ApiService } from '../../core/api.service';
import type { AppNotification } from '../../core/models';

const POLL_MS = 10_000;

/** A bell with an unread count. Opening it lists mentions and replies; clicking one opens its board. */
@Component({
  selector: 'app-notification-bell',
  imports: [DatePipe],
  template: `
    <button
      type="button"
      class="bell"
      (click)="toggle()"
      aria-label="Notifications"
      data-testid="bell"
    >
      <svg viewBox="0 0 24 24">
        <path d="M6 9a6 6 0 1112 0c0 5 2 6 2 6H4s2-1 2-6M10 19a2 2 0 004 0" />
      </svg>
      @if (unread() > 0) {
        <span class="count" data-testid="unread">{{ unread() > 9 ? '9+' : unread() }}</span>
      }
      <span class="label">Notifications</span>
    </button>

    @if (open()) {
      <div class="shield" (click)="open.set(false)" role="presentation"></div>
      <div class="menu" role="menu">
        <h3>Notifications</h3>
        @for (n of items(); track n.id) {
          <button type="button" class="item" [class.new]="!n.readAt" (click)="go(n)">
            <span class="line">
              <b>{{ n.actorName }}</b>
              {{ n.kind === 'mention' ? 'mentioned you' : 'replied' }} in
              <b>{{ n.boardTitle }}</b>
            </span>
            <span class="snip">{{ n.snippet }}</span>
            <span class="when">{{ n.createdAt | date: 'MMM d, h:mm a' }}</span>
          </button>
        } @empty {
          <p class="none">You're all caught up.</p>
        }
      </div>
    }
  `,
  styles: `
    :host {
      position: relative;
      display: inline-block;
    }
    .bell {
      position: relative;
      width: 36px;
      height: 36px;
      display: grid;
      place-items: center;
      border: 1px solid var(--border);
      border-radius: 11px;
      background: var(--surface);
      color: var(--muted);
      transition: color 0.15s;
    }
    .bell:hover {
      color: var(--text);
    }
    .label {
      display: none;
    }
    /* In the board's menu on small screens the bell is a tile, and its list a bottom sheet. */
    @media (max-width: 900px) {
      :host-context(.extras) .bell {
        width: 100%;
        height: 68px;
        align-content: center;
        gap: 6px;
        border-radius: 16px;
      }
      :host-context(.extras) .label {
        display: block;
        font-size: 12px;
        font-weight: 600;
      }
      :host-context(.extras) .menu {
        position: fixed;
        top: auto;
        left: 0;
        bottom: 0;
        width: auto;
        max-height: 70dvh;
        border-radius: 22px 22px 0 0;
      }
    }
    svg {
      width: 18px;
      height: 18px;
      fill: none;
      stroke: currentColor;
      stroke-width: 1.8;
      stroke-linecap: round;
      stroke-linejoin: round;
    }
    .count {
      position: absolute;
      top: -5px;
      right: -5px;
      min-width: 18px;
      height: 18px;
      padding: 0 4px;
      display: grid;
      place-items: center;
      border-radius: 9px;
      background: var(--gradient);
      color: #fff;
      font-size: 11px;
      font-weight: 700;
      box-shadow: 0 2px 8px rgba(91, 91, 240, 0.5);
    }
    .shield {
      position: fixed;
      inset: 0;
      z-index: 40;
    }
    .menu {
      position: absolute;
      right: 0;
      top: 44px;
      z-index: 41;
      width: 330px;
      max-height: 420px;
      overflow: auto;
      padding: 8px;
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: 16px;
      box-shadow: var(--shadow-lg);
      animation: pop 0.18s var(--ease) both;
    }
    h3 {
      margin: 6px 8px 8px;
      font-size: 11px;
      text-transform: uppercase;
      letter-spacing: 0.08em;
      color: var(--muted);
    }
    .item {
      width: 100%;
      display: grid;
      gap: 2px;
      text-align: left;
      padding: 10px;
      border: 0;
      border-radius: 10px;
      background: none;
      color: var(--text);
      font-size: 13px;
    }
    .item:hover {
      background: var(--surface-2);
    }
    .item.new {
      background: var(--accent-soft);
    }
    .snip {
      color: var(--muted);
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .when {
      color: var(--muted);
      font-size: 11px;
    }
    .none {
      padding: 18px;
      text-align: center;
      color: var(--muted);
      font-size: 13px;
    }
  `,
})
export class NotificationBell implements OnInit, OnDestroy {
  private readonly api = inject(ApiService);
  private readonly router = inject(Router);
  private timer?: ReturnType<typeof setInterval>;

  readonly items = signal<AppNotification[]>([]);
  readonly unread = signal(0);
  readonly open = signal(false);
  /** A notification was chosen, so whatever holds the bell can get out of the way. */
  readonly picked = output();

  ngOnInit(): void {
    void this.refresh();
    this.timer = setInterval(() => void this.refresh(), POLL_MS);
  }

  ngOnDestroy(): void {
    clearInterval(this.timer);
  }

  async toggle(): Promise<void> {
    const opening = !this.open();
    this.open.set(opening);
    if (!opening) return;
    await this.refresh();
    // Keep unread items highlighted while the list is open, but clear the badge.
    if (this.unread() > 0) {
      await firstValueFrom(this.api.markNotificationsRead());
      this.unread.set(0);
    }
  }

  async go(n: AppNotification): Promise<void> {
    this.open.set(false);
    this.picked.emit();
    await this.router.navigate(['/boards', n.boardId], {
      queryParams: n.objectId ? { comments: n.objectId } : { comments: 'all' },
    });
  }

  private async refresh(): Promise<void> {
    try {
      const { notifications, unread } = await firstValueFrom(this.api.listNotifications());
      this.items.set(notifications);
      this.unread.set(unread);
    } catch {
      // Notifications are a nicety; a failed poll just tries again next time.
    }
  }
}
