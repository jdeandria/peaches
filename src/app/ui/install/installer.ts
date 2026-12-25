import { inject, Injectable } from '@angular/core';
import { MatDialog } from '@angular/material/dialog';
import { MatSnackBar } from '@angular/material/snack-bar';

import { Pwa } from '../../state/pwa';
import { InstallDialog } from './install-dialog';

/** Remembers, on this device, that installing has been offered. */
const OFFERED_KEY = 'pch.install-offered';

/**
 * Gets the app installed, whatever the browser: its own install prompt
 * where there is one, otherwise the steps to its "Add to Home Screen" (or
 * Dock) command. Nothing is offered once the app is installed, or in a
 * browser that cannot install it.
 */
@Injectable({ providedIn: 'root' })
export class Installer {
  private readonly pwa = inject(Pwa);
  private readonly dialog = inject(MatDialog);
  private readonly snackBar = inject(MatSnackBar);

  /** True when there is something to offer. */
  readonly available = this.pwa.installable;

  /** Installs: the browser's prompt, or how to do it by hand. */
  install(): void {
    if (this.pwa.canInstall()) {
      void this.pwa.install();
    } else if (this.pwa.guide && !this.pwa.installed()) {
      this.dialog.open(InstallDialog, {
        data: this.pwa.guide,
        width: '400px',
        maxWidth: 'calc(100vw - 32px)',
      });
    }
  }

  /**
   * Suggests installing, once per device: after that it is a tap away on
   * the sign-in screen and in Settings, and does not ask again.
   */
  offerOnce(): void {
    if (!this.available() || this.offered()) return;
    this.remember();
    this.snackBar
      .open('Install Peaches to open it like any other app.', 'Install', { duration: 12_000 })
      .onAction()
      .subscribe(() => this.install());
  }

  private offered(): boolean {
    try {
      return localStorage.getItem(OFFERED_KEY) !== null;
    } catch {
      // No storage (private mode): asking on every visit would be worse.
      return true;
    }
  }

  private remember(): void {
    try {
      localStorage.setItem(OFFERED_KEY, '1');
    } catch {
      // Not reached: `offered` already said yes.
    }
  }
}
