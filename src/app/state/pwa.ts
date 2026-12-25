import { computed, DestroyRef, inject, Injectable, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { MatSnackBar } from '@angular/material/snack-bar';
import { SwUpdate, VersionReadyEvent } from '@angular/service-worker';
import { filter } from 'rxjs';

/** The non-standard event Chromium fires when the app can be installed. */
interface BeforeInstallPromptEvent extends Event {
  prompt(): Promise<void>;
  readonly userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

/**
 * A browser that can install the app but has no prompt for it: the user has
 * to use the browser's own command, and we can only say where it is.
 */
export type InstallGuide = 'ios-safari' | 'ios-other' | 'mac-safari' | 'android-firefox';

/**
 * Which {@link InstallGuide} a browser needs, or null: either it prompts
 * (Chromium: Chrome, Edge, Samsung Internet…), or it cannot install at all
 * (Firefox on desktop, Safari before 17 on a Mac).
 */
export function installGuideFor(nav: {
  readonly userAgent: string;
  readonly maxTouchPoints?: number;
}): InstallGuide | null {
  const ua = nav.userAgent;
  // An iPad asking for desktop sites calls itself a Mac, but has a touch screen.
  const ios =
    /iPad|iPhone|iPod/.test(ua) || (/Macintosh/.test(ua) && (nav.maxTouchPoints ?? 0) > 1);
  if (ios) {
    // Every iOS browser can add to the Home Screen from Share (since 16.4);
    // apps that open pages inside themselves cannot, and say to use Safari.
    const safari =
      /Version\/[\d.]+.*Safari\//.test(ua) && !/CriOS|FxiOS|EdgiOS|OPiOS|OPT\//.test(ua);
    return safari ? 'ios-safari' : 'ios-other';
  }
  if (/Android/.test(ua)) return /Firefox\//.test(ua) ? 'android-firefox' : null;
  if (/Macintosh/.test(ua) && /Safari\//.test(ua) && !/Chrom|Edg\/|OPR\/|Firefox\//.test(ua)) {
    return Number(/Version\/(\d+)/.exec(ua)?.[1] ?? 0) >= 17 ? 'mac-safari' : null;
  }
  return null;
}

/** True when running as an installed app rather than in a browser tab. */
function runsInstalled(): boolean {
  if (typeof window === 'undefined') return false;
  // iOS says so on `navigator`; everyone else through the display mode.
  if ((navigator as Navigator & { standalone?: boolean }).standalone === true) return true;
  if (typeof matchMedia === 'undefined') return false;
  return ['standalone', 'window-controls-overlay'].some(
    (mode) => matchMedia(`(display-mode: ${mode})`).matches,
  );
}

/** How often an open app checks for a new deployment. */
const UPDATE_CHECK_MS = 30 * 60_000;

/**
 * Progressive-web-app plumbing: offers a reload when a new version has been
 * downloaded in the background, recovers from a broken cache, and knows how
 * this browser installs the app (its own prompt, or a command the user has
 * to find) so the UI can offer "Install app" everywhere it is possible.
 */
@Injectable({ providedIn: 'root' })
export class Pwa {
  private readonly updates = inject(SwUpdate);
  private readonly snackBar = inject(MatSnackBar);
  private deferredPrompt: BeforeInstallPromptEvent | null = null;

  /** True when the browser will show an install prompt on request. */
  readonly canInstall = signal(false);

  /** True when running as an installed app rather than in a browser tab. */
  readonly installed = signal(runsInstalled());

  /** Where this browser keeps its install command, if it never prompts. */
  readonly guide: InstallGuide | null =
    typeof navigator === 'undefined' ? null : installGuideFor(navigator);

  /** True when the app is not installed and this browser can install it. */
  readonly installable = computed(
    () => !this.installed() && (this.canInstall() || this.guide !== null),
  );

  constructor() {
    const destroyRef = inject(DestroyRef);

    if (this.updates.isEnabled) {
      this.updates.versionUpdates
        .pipe(
          filter((e): e is VersionReadyEvent => e.type === 'VERSION_READY'),
          takeUntilDestroyed(destroyRef),
        )
        .subscribe(() => {
          this.snackBar
            .open('A new version of Peaches is ready.', 'Reload', { duration: 0 })
            .onAction()
            .subscribe(() => location.reload());
        });
      this.updates.unrecoverable.pipe(takeUntilDestroyed(destroyRef)).subscribe(() => {
        this.snackBar
          .open('Peaches needs to reload to keep working offline.', 'Reload', { duration: 0 })
          .onAction()
          .subscribe(() => location.reload());
      });
      const timer = setInterval(
        () => void this.updates.checkForUpdate().catch(() => undefined),
        UPDATE_CHECK_MS,
      );
      destroyRef.onDestroy(() => clearInterval(timer));
    }

    if (typeof window !== 'undefined') {
      const onPrompt = (event: Event) => {
        // Keep the browser's mini-infobar quiet; we offer install ourselves.
        event.preventDefault();
        this.deferredPrompt = event as BeforeInstallPromptEvent;
        this.canInstall.set(true);
      };
      const onInstalled = () => {
        this.deferredPrompt = null;
        this.canInstall.set(false);
        this.installed.set(true);
      };
      window.addEventListener('beforeinstallprompt', onPrompt);
      window.addEventListener('appinstalled', onInstalled);
      destroyRef.onDestroy(() => {
        window.removeEventListener('beforeinstallprompt', onPrompt);
        window.removeEventListener('appinstalled', onInstalled);
      });
    }
  }

  /** Shows the browser's install prompt. Resolves true if the user accepted. */
  async install(): Promise<boolean> {
    const prompt = this.deferredPrompt;
    if (!prompt) return false;
    this.deferredPrompt = null;
    this.canInstall.set(false);
    await prompt.prompt();
    return (await prompt.userChoice).outcome === 'accepted';
  }
}
