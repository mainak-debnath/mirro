import { Injectable, computed, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { ApiService } from './api.service';
import type { AuthResponse, PublicUser } from './models';

const TOKEN_KEY = 'mirro.token';

/**
 * Holds who is signed in. The access token lives in localStorage so a page reload
 * keeps the session; the user object is re-fetched from the server on startup so a
 * deleted or changed account is noticed straight away.
 */
@Injectable({ providedIn: 'root' })
export class AuthService {
  private readonly api = inject(ApiService);
  private readonly router = inject(Router);

  private readonly tokenSignal = signal<string | null>(localStorage.getItem(TOKEN_KEY));
  private readonly userSignal = signal<PublicUser | null>(null);

  readonly token = this.tokenSignal.asReadonly();
  readonly user = this.userSignal.asReadonly();
  readonly isSignedIn = computed(() => this.tokenSignal() !== null);

  /** Resolves once we know whether the stored token is still valid. */
  async restore(): Promise<void> {
    if (!this.tokenSignal() || this.userSignal()) return;
    try {
      this.userSignal.set((await firstValueFrom(this.api.me())).user);
    } catch {
      this.clear();
    }
  }

  async login(email: string, password: string): Promise<void> {
    this.accept(await firstValueFrom(this.api.login({ email, password })));
  }

  async register(email: string, password: string, displayName: string): Promise<void> {
    this.accept(await firstValueFrom(this.api.register({ email, password, displayName })));
  }

  logout(): void {
    this.clear();
    void this.router.navigateByUrl('/login');
  }

  /** Forget the session without navigating (used when the server says 401). */
  clear(): void {
    localStorage.removeItem(TOKEN_KEY);
    this.tokenSignal.set(null);
    this.userSignal.set(null);
  }

  private accept(response: AuthResponse): void {
    localStorage.setItem(TOKEN_KEY, response.token);
    this.tokenSignal.set(response.token);
    this.userSignal.set(response.user);
  }
}
