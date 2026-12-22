import { Injectable, signal } from '@angular/core';

export type ThemeName = 'light' | 'dark';

const KEY = 'mirro.theme';

/**
 * Light or dark look for the whole app. The choice is remembered; the first time it
 * follows the operating system setting. Components read colours from CSS variables, so
 * switching is just flipping an attribute on the root element.
 */
@Injectable({ providedIn: 'root' })
export class ThemeService {
  readonly theme = signal<ThemeName>(this.initial());

  constructor() {
    this.apply(this.theme());
  }

  toggle(): void {
    this.set(this.theme() === 'dark' ? 'light' : 'dark');
  }

  set(theme: ThemeName): void {
    this.theme.set(theme);
    localStorage.setItem(KEY, theme);
    this.apply(theme);
  }

  private initial(): ThemeName {
    const saved = localStorage.getItem(KEY);
    if (saved === 'light' || saved === 'dark') return saved;
    return window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  }

  private apply(theme: ThemeName): void {
    document.documentElement.dataset['theme'] = theme;
  }
}
