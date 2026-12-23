import { inject } from '@angular/core';
import { Router, type CanActivateFn } from '@angular/router';
import { AuthService } from './auth.service';

// Note: inject() only works before the first `await`, so every dependency is
// resolved at the top of each guard.

/** Lets signed-in users through; everyone else goes to /login and comes back afterwards. */
export const authGuard: CanActivateFn = async (_route, state) => {
  const auth = inject(AuthService);
  const router = inject(Router);
  await auth.restore();
  if (auth.isSignedIn()) return true;
  return router.createUrlTree(['/login'], { queryParams: { returnUrl: state.url } });
};

/** Keeps signed-in users away from the login and register pages. */
export const guestGuard: CanActivateFn = async () => {
  const auth = inject(AuthService);
  const router = inject(Router);
  await auth.restore();
  return auth.isSignedIn() ? router.createUrlTree(['/boards']) : true;
};

/** Public pages that look different when signed in: waits for the saved session, then always lets you in. */
export const sessionAwareGuard: CanActivateFn = async () => {
  const auth = inject(AuthService);
  await auth.restore();
  return true;
};
