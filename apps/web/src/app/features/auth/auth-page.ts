import { Component, inject, input, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { loginSchema, registerSchema } from '@mirro/shared';
import { errorCode, errorMessage } from '../../core/api.service';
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
  /** Which input the message is about, so it can be outlined. */
  readonly errorField = signal<'displayName' | 'email' | 'password' | null>(null);
  /** What to offer next to the message, when there is an obvious next step. */
  readonly errorHint = signal<'create-account' | 'sign-in' | null>(null);
  readonly busy = signal(false);
  /** True when the person was sent here because a page needs them signed in. */
  readonly cameFromLink = !!this.route.snapshot.queryParamMap.get('returnUrl');

  private fail(
    message: string,
    field: 'displayName' | 'email' | 'password' | null = null,
    hint: 'create-account' | 'sign-in' | null = null,
  ): void {
    this.error.set(message);
    this.errorField.set(field);
    this.errorHint.set(hint);
  }

  async submit(): Promise<void> {
    this.fail('');
    const isRegister = this.mode() === 'register';
    const parsed = isRegister
      ? registerSchema.safeParse({
          email: this.email,
          password: this.password,
          displayName: this.displayName,
        })
      : loginSchema.safeParse({ email: this.email, password: this.password });

    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      const field = issue?.path[0];
      this.fail(
        issue?.message ?? 'Please check the form.',
        field === 'displayName' || field === 'email' || field === 'password' ? field : null,
      );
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
      const message = errorMessage(error);
      switch (errorCode(error)) {
        case 'unknown_email':
          this.fail(`${message}.`, 'email', 'create-account');
          break;
        case 'wrong_password':
          this.fail(`${message}. Check it and try again.`, 'password');
          break;
        case 'email_taken':
          this.fail(`${message}.`, 'email', 'sign-in');
          break;
        case 'too_many_attempts':
          this.fail(message, 'password');
          break;
        default:
          this.fail(message);
      }
    } finally {
      this.busy.set(false);
    }
  }
}
