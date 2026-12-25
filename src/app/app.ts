import { ChangeDetectionStrategy, Component, computed, effect, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { MatButton } from '@angular/material/button';
import { NavigationEnd, Router, RouterOutlet } from '@angular/router';
import { filter, map } from 'rxjs';

import { AppState } from './state/app-state';
import { Pwa } from './state/pwa';
import { Installer } from './ui/install/installer';
import { Splash } from './ui/layout/splash';

/**
 * The root: the splash while the session settles, then the router. Follows
 * auth changes so signing in or out lands on the right page.
 *
 * Signing in happens on the same splash (the sign-in page is the splash
 * with a button), so the root keeps its own up until the router has reached
 * the page the session calls for: start-up, sign-in and the way into the
 * app are one unbroken screen.
 */
@Component({
  selector: 'app-root',
  imports: [RouterOutlet, Splash, MatButton],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @switch (view()) {
      @case ('loading') {
        <pch-splash>
          <span class="pch-visually-hidden" role="status">Loading Peaches</span>
        </pch-splash>
      }
      @case ('error') {
        <pch-splash>
          <div class="error" role="alert">
            <p>Peaches could not load your profile. Check your connection and try again.</p>
            <button matButton="tonal" type="button" (click)="reload()">Try again</button>
          </div>
        </pch-splash>
      }
      @default {
        <router-outlet />
      }
    }
  `,
  styles: `
    .error {
      display: grid;
      justify-items: center;
      gap: 12px;
    }
    .error p {
      margin: 0;
      font: var(--mat-sys-body-medium);
      letter-spacing: var(--mat-sys-body-medium-tracking);
      text-wrap: balance;
    }
  `,
})
export class App {
  protected readonly state = inject(AppState);
  private readonly router = inject(Router);
  private readonly installer = inject(Installer);

  /** Where the router is, once each navigation has finished. */
  private readonly url = toSignal(
    this.router.events.pipe(
      filter((e) => e instanceof NavigationEnd),
      map(() => this.router.url),
    ),
    { initialValue: this.router.url },
  );

  /**
   * What to show: the session's own splash, or the router's `page`. After
   * signing in or out the router is still on the old page for a moment (the
   * next one may have to load), and the splash covers that.
   */
  protected readonly view = computed(() => {
    const status = this.state.status();
    if (status === 'loading' || status === 'error') return status;
    const onSignIn = this.url().startsWith('/sign-in');
    return onSignIn === (status === 'signedOut') ? 'page' : 'loading';
  });

  constructor() {
    // Created eagerly so update and install prompts are caught early.
    inject(Pwa);

    effect(() => {
      const status = this.state.status();
      const onSignIn = this.router.url.startsWith('/sign-in');
      if (status === 'signedOut' && !onSignIn) void this.router.navigateByUrl('/sign-in');
      if (status === 'ready' && onSignIn) void this.router.navigateByUrl('/');
    });

    // In a browser tab, suggest installing once the Peach is in the app
    // (the browser may only say it can a little after start-up).
    effect(() => {
      if (this.view() === 'page' && this.state.status() === 'ready') this.installer.offerOnce();
    });
  }

  protected reload(): void {
    location.reload();
  }
}
