import type { OnInit } from '@angular/core';
import { Component, inject, input, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { ApiService, errorMessage } from '../../core/api.service';

/** Landing page for a share link: redeems it, then opens the board. */
@Component({
  selector: 'app-join-page',
  imports: [RouterLink],
  template: `
    <main class="wrap">
      <div class="card">
        @if (error()) {
          <h1>We could not open that board</h1>
          <p class="error" role="alert">{{ error() }}</p>
          <a class="btn primary" routerLink="/boards">Go to my boards</a>
        } @else {
          <span class="spinner"></span>
          <h1>Joining the board…</h1>
          <p class="muted">Hang on while we check your invite.</p>
        }
      </div>
    </main>
  `,
  styles: `
    .wrap {
      min-height: 100vh;
      display: grid;
      place-items: center;
      padding: 24px;
    }
    .card {
      width: 100%;
      max-width: 400px;
      display: grid;
      justify-items: center;
      gap: 14px;
      text-align: center;
      padding: 40px 32px;
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: 16px;
      box-shadow: var(--shadow);
    }
    h1 {
      font-size: 20px;
      letter-spacing: -0.02em;
    }
    .muted {
      color: var(--muted);
    }
  `,
})
export class JoinPage implements OnInit {
  private readonly api = inject(ApiService);
  private readonly router = inject(Router);

  /** Bound from the `:token` route parameter. */
  readonly token = input.required<string>();
  readonly error = signal('');

  async ngOnInit(): Promise<void> {
    try {
      const { boardId } = await firstValueFrom(this.api.joinShareLink(this.token()));
      await this.router.navigate(['/boards', boardId], { replaceUrl: true });
    } catch (error) {
      this.error.set(errorMessage(error));
    }
  }
}
