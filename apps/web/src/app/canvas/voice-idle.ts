/** How long to wait for the first words after the microphone opens (it may be asking permission). */
export const FIRST_WORDS_MS = 20_000;
/** How long a pause after speech ends the session. */
export const PAUSE_MS = 5_000;

export interface IdleDeps {
  later?: (fn: () => void, ms: number) => unknown;
  cancel?: (handle: unknown) => void;
}

/**
 * Calls `onIdle` once nothing has happened for a while. Every `arm` restarts the wait,
 * so keep calling it while the person is still talking.
 */
export class IdleStop {
  private handle: unknown = null;

  constructor(
    private readonly onIdle: () => void,
    private readonly deps: IdleDeps = {},
  ) {}

  arm(ms: number): void {
    this.clear();
    const later = this.deps.later ?? ((fn, wait) => setTimeout(fn, wait));
    this.handle = later(() => {
      this.handle = null;
      this.onIdle();
    }, ms);
  }

  clear(): void {
    if (this.handle === null) return;
    const cancel = this.deps.cancel ?? ((h) => clearTimeout(h as ReturnType<typeof setTimeout>));
    cancel(this.handle);
    this.handle = null;
  }
}
