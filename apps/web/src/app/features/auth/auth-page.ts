import { Component, inject, input, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { loginSchema, registerSchema } from '@mirro/shared';
import { errorMessage } from '../../core/api.service';
import { AuthService } from '../../core/auth.service';
import { ThemeService } from '../../core/theme.service';

/** One page for both sign-in and sign-up; the route's `mode` data picks which. */
@Component({
  selector: 'app-auth-page',
  imports: [FormsModule, RouterLink],
  templateUrl: './auth-page.html',
  styleUrl: './auth-page.css',
})
export class AuthPage {
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  readonly themeService = inject(ThemeService);

  readonly mode = input<'login' | 'register'>('login');

  email = '';
  password = '';
  displayName = '';
  readonly error = signal('');
  readonly busy = signal(false);

  async submit(): Promise<void> {
    this.error.set('');
    const isRegister = this.mode() === 'register';
    const parsed = isRegister
      ? registerSchema.safeParse({
          email: this.email,
          password: this.password,
          displayName: this.displayName,
        })
      : loginSchema.safeParse({ email: this.email, password: this.password });

    if (!parsed.success) {
      this.error.set(parsed.error.issues[0]?.message ?? 'Please check the form.');
      return;
    }

    this.busy.set(true);
    try {
      if (isRegister) {
        const data = parsed.data as { email: string; password: string; displayName: string };
        await this.auth.register(data.email, data.password, data.displayName);
      } else {
        await this.auth.login(parsed.data.email, parsed.data.password);
      }
      const returnUrl = this.route.snapshot.queryParamMap.get('returnUrl');
      await this.router.navigateByUrl(
        returnUrl && returnUrl.startsWith('/') ? returnUrl : '/boards',
      );
    } catch (error) {
      this.error.set(errorMessage(error));
    } finally {
      this.busy.set(false);
    }
  }
}
