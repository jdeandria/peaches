import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { MatButton } from '@angular/material/button';

import { AuthService, AuthUser } from '../../../application/auth-service';
import { errorMessage } from '../../../application/errors';
import { AppState } from '../../../state/app-state';
import { Installer } from '../../install/installer';
import { Splash } from '../../layout/splash';

/**
 * Sign in with Google (port of `SignInScreen`): the splash, with the button
 * under it, so starting up and signing in are one screen. A first sign-in
 * creates the account. Once signed in, the root component moves on to the
 * Workout tab by itself.
 *
 * In a browser tab it also offers to install the app, in the corner: best
 * done before signing in, since an installed copy keeps its own session on
 * some platforms (iOS).
 */
@Component({
  selector: 'pch-sign-in-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [MatButton, Splash],
  template: `
    <pch-splash>
      @if (providers.has('google')) {
        <button
          class="go"
          matButton="filled"
          type="button"
          [disabled]="busy()"
          (click)="signInWithGoogle()"
        >
          Continue with Google
        </button>
      }
    </pch-splash>
    @if (installer.available()) {
      <button class="install" matButton="tonal" type="button" (click)="installer.install()">
        <span matButtonIcon class="material-symbols-rounded" aria-hidden="true"
          >install_mobile</span
        >
        Install app
      </button>
    }
  `,
  styles: `
    :host {
      display: block;
      position: relative;
    }
    /* Out of the way in the corner: the centre stays the one button. */
    .install {
      position: absolute;
      inset-block-start: max(12px, env(safe-area-inset-top));
      inset-inline-end: max(12px, env(safe-area-inset-right));
      animation: go-in 500ms var(--pch-ease-emphasized-decelerate) both;
    }
    .install .material-symbols-rounded {
      margin-inline-end: 8px;
      font-size: 18px;
    }
    .go {
      --mat-button-filled-container-height: 56px;
      --mat-button-filled-label-text-size: 1rem;
      inline-size: 100%;
      animation: go-in 500ms var(--pch-ease-emphasized-decelerate) both;
    }
    @keyframes go-in {
      from {
        opacity: 0;
        transform: translateY(8px);
      }
    }
    @media (prefers-reduced-motion: reduce) {
      .install,
      .go {
        animation: none;
      }
    }
  `,
})
export class SignInPage {
  private readonly state = inject(AppState);
  private readonly auth: AuthService = this.state.auth;

  protected readonly installer = inject(Installer);
  protected readonly providers = this.auth.availableProviders;
  protected readonly busy = signal(false);

  constructor() {
    // A redirect sign-in (Firebase on some browsers) finishes after the page
    // reloads; surface its failure here.
    const auth = this.auth as AuthService & { redirectResult?: Promise<AuthUser | null> };
    if ('redirectResult' in auth && auth.redirectResult) {
      this.busy.set(true);
      auth.redirectResult
        .catch((e: unknown) => this.state.toast(errorMessage(e)))
        .finally(() => this.busy.set(false));
    }
  }

  protected async signInWithGoogle(): Promise<void> {
    if (this.busy()) return;
    this.busy.set(true);
    try {
      await this.auth.signInWithGoogle();
    } catch (e) {
      this.state.toast(errorMessage(e));
    } finally {
      this.busy.set(false);
    }
  }
}
