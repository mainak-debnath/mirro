import type { Routes } from '@angular/router';
import { authGuard, guestGuard } from './core/auth.guard';

export const routes: Routes = [
  {
    path: 'login',
    canActivate: [guestGuard],
    data: { mode: 'login' },
    loadComponent: () => import('./features/auth/auth-page').then((m) => m.AuthPage),
  },
  {
    path: 'register',
    canActivate: [guestGuard],
    data: { mode: 'register' },
    loadComponent: () => import('./features/auth/auth-page').then((m) => m.AuthPage),
  },
  {
    path: 'boards',
    canActivate: [authGuard],
    loadComponent: () => import('./features/boards/boards-page').then((m) => m.BoardsPage),
  },
  {
    path: 'boards/:boardId',
    canActivate: [authGuard],
    loadComponent: () => import('./features/board/board-page').then((m) => m.BoardPage),
  },
  {
    path: 'join/:token',
    canActivate: [authGuard],
    loadComponent: () => import('./features/boards/join-page').then((m) => m.JoinPage),
  },
  { path: '', pathMatch: 'full', redirectTo: 'boards' },
  { path: '**', redirectTo: 'boards' },
];
