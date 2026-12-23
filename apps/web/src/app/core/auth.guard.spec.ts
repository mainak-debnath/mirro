import { TestBed } from '@angular/core/testing';
import type { UrlTree } from '@angular/router';
import { Router, type ActivatedRouteSnapshot, type RouterStateSnapshot } from '@angular/router';
import { beforeEach, describe, expect, it } from 'vitest';
import { authGuard, guestGuard, sessionAwareGuard } from './auth.guard';
import { AuthService } from './auth.service';

const run = (guard: typeof authGuard, url = '/boards') =>
  TestBed.runInInjectionContext(() =>
    guard({} as ActivatedRouteSnapshot, { url } as RouterStateSnapshot),
  ) as Promise<boolean | UrlTree>;

describe('route guards', () => {
  beforeEach(() => {
    localStorage.clear();
    TestBed.configureTestingModule({
      providers: [
        { provide: Router, useValue: { createUrlTree: (commands: string[]) => commands.join('') } },
        { provide: AuthService, useValue: authStub },
      ],
    });
  });

  const authStub = {
    signedIn: false,
    restore: async () => undefined,
    isSignedIn: () => authStub.signedIn,
  };

  it('sends a signed-out visitor to /login instead of throwing', async () => {
    authStub.signedIn = false;
    expect(await run(authGuard)).toBe('/login');
  });

  it('lets a signed-in user through', async () => {
    authStub.signedIn = true;
    expect(await run(authGuard)).toBe(true);
  });

  it('keeps a signed-in user off the login page', async () => {
    authStub.signedIn = true;
    expect(await run(guestGuard)).toBe('/boards');
  });

  it('lets a guest see the login page', async () => {
    authStub.signedIn = false;
    expect(await run(guestGuard)).toBe(true);
  });

  it('shows the home page to everyone, signed in or not', async () => {
    authStub.signedIn = true;
    expect(await run(sessionAwareGuard, '/')).toBe(true);
    authStub.signedIn = false;
    expect(await run(sessionAwareGuard, '/')).toBe(true);
  });
});
