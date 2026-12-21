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
      @if (error()) {
        <p class="error" role="alert">{{ error() }}</p>
        <a class="btn" routerLink="/boards">Go to my boards</a>
      } @else {
        <p>Opening shared board…</p>
      }
    </main>
  `,
  styles: `
    .wrap {
      min-height: 100vh;
      display: grid;
      place-content: center;
      justify-items: center;
      gap: 12px;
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
