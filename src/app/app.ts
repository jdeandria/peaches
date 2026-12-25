import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  signal,
  untracked,
} from '@angular/core';
import { Router, RouterOutlet } from '@angular/router';

import { AppState } from './state/app-state';
import { Pwa } from './state/pwa';
import { SPLASH_LINGER_MS } from './state/tokens';
import { Splash } from './ui/layout/splash';

/**
 * When the static splash in `index.html` went up (ms on the page clock), if
 * this page has one.
 */
function staticSplashUpAt(): number | null {
  const at = Number(document.getElementById('splash')?.dataset['shownAt']);
  return Number.isFinite(at) ? at : null;
}

/**
 * The root: a splash while the session settles, then the router. Follows
 * auth changes so signing in or out lands on the right page.
 *
 * The splash always stays up for at least {@link SPLASH_LINGER_MS}, counted
 * from when it first painted (the static one in `index.html` included), so
 * a fast start still leaves time to read it.
 */
@Component({
  selector: 'app-root',
  imports: [RouterOutlet, Splash],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @switch (view()) {
      @case ('loading') {
        <pch-splash role="status" aria-live="polite">
          <span class="pch-visually-hidden">Loading Peaches</span>
        </pch-splash>
      }
      @case ('error') {
        <pch-splash role="alert">
          <p>Peaches could not load your profile. Check your connection and try again.</p>
          <button type="button" (click)="reload()">Try again</button>
        </pch-splash>
      }
      @default {
        <router-outlet />
      }
    }
  `,
})
export class App {
  protected readonly state = inject(AppState);
  private readonly router = inject(Router);
  private readonly linger = inject(SPLASH_LINGER_MS);

  /** When the splash last went up (ms on the page clock). */
  private splashUpAt = staticSplashUpAt() ?? performance.now();
  /** The splash has been up long enough to be read. */
  private readonly lingered = signal(false);

  /** The session status, held at `loading` until the splash has lingered. */
  protected readonly view = computed(() => (this.lingered() ? this.state.status() : 'loading'));

  constructor() {
    // Created eagerly so update and install prompts are caught early.
    inject(Pwa);

    effect((onCleanup) => {
      if (this.state.status() === 'loading') {
        // Back on the splash (signing in): it lingers afresh.
        if (untracked(this.lingered)) {
          this.splashUpAt = performance.now();
          this.lingered.set(false);
        }
        return;
      }
      const left = this.splashUpAt + this.linger - performance.now();
      if (left <= 0) {
        this.lingered.set(true);
        return;
      }
      const timer = setTimeout(() => this.lingered.set(true), left);
      onCleanup(() => clearTimeout(timer));
    });

    effect(() => {
      const status = this.state.status();
      const onSignIn = this.router.url.startsWith('/sign-in');
      if (status === 'signedOut' && !onSignIn) void this.router.navigateByUrl('/sign-in');
      if (status === 'ready' && onSignIn) void this.router.navigateByUrl('/');
    });
  }

  protected reload(): void {
    location.reload();
  }
}
