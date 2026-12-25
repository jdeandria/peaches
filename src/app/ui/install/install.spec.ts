import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { MatDialog } from '@angular/material/dialog';
import { MatSnackBar } from '@angular/material/snack-bar';

import { InstallGuide, Pwa } from '../../state/pwa';
import { settle } from '../../../testing/test-app';
import { Installer } from './installer';

describe('Installer', () => {
  const text = () => document.body.textContent?.replace(/\s+/g, ' ') ?? '';

  /** A browser that prompts (`canInstall`), needs a guide, or can do neither. */
  function browser(
    options: { canInstall?: boolean; guide?: InstallGuide; installed?: boolean } = {},
  ) {
    const canInstall = signal(options.canInstall ?? false);
    const installed = signal(options.installed ?? false);
    const guide = options.guide ?? null;
    const pwa = {
      canInstall,
      installed,
      guide,
      installable: () => !installed() && (canInstall() || guide !== null),
      install: vi.fn(async () => true),
    };
    TestBed.configureTestingModule({ providers: [{ provide: Pwa, useValue: pwa }] });
    return { pwa, installer: TestBed.inject(Installer) };
  }

  beforeEach(() => localStorage.clear());

  afterEach(async () => {
    TestBed.inject(MatSnackBar).dismiss();
    TestBed.inject(MatDialog).closeAll();
    await settle();
  });

  it("uses the browser's own install prompt where there is one", () => {
    const { pwa, installer } = browser({ canInstall: true });
    expect(installer.available()).toBe(true);
    installer.install();
    expect(pwa.install).toHaveBeenCalled();
    expect(text()).not.toContain('Install Peaches');
  });

  it.each<[InstallGuide, string]>([
    ['ios-safari', 'Tap Share, in the toolbar or under •••'],
    ['ios-other', 'Open this page in Safari'],
    ['mac-safari', 'Choose Add to Dock…'],
    ['android-firefox', 'Tap Install, or Add app to Home screen'],
  ])('shows where the install command is in a browser without a prompt: %s', async (guide, how) => {
    const { pwa, installer } = browser({ guide });
    expect(installer.available()).toBe(true);
    installer.install();
    await settle();
    expect(pwa.install).not.toHaveBeenCalled();
    const dialog = document.querySelector('pch-install-dialog')!;
    expect(document.querySelector('h2')?.textContent).toBe('Install Peaches');
    expect(dialog.querySelectorAll('ol li')).toHaveLength(3);
    expect(text()).toContain(how);
  });

  it('offers nothing once installed, or where the browser cannot install', async () => {
    for (const options of [{ guide: 'ios-safari' as const, installed: true }, {}]) {
      TestBed.resetTestingModule();
      const { pwa, installer } = browser(options);
      expect(installer.available()).toBe(false);
      installer.install();
      installer.offerOnce();
      await settle();
      expect(pwa.install).not.toHaveBeenCalled();
      expect(document.querySelector('pch-install-dialog')).toBeNull();
      expect(text()).not.toContain('Install Peaches');
    }
  });

  it('suggests installing once per device, and installs from the suggestion', async () => {
    const { pwa, installer } = browser({ canInstall: true });
    const open = vi.spyOn(MatSnackBar.prototype, 'open');
    installer.offerOnce();
    await settle();
    expect(text()).toContain('Install Peaches to open it like any other app.');
    Array.from(document.querySelectorAll<HTMLButtonElement>('mat-snack-bar-container button'))
      .find((b) => b.textContent?.trim() === 'Install')!
      .click();
    await settle();
    expect(pwa.install).toHaveBeenCalledTimes(1);

    // Not again: not now, and not on the next visit.
    installer.offerOnce();
    TestBed.resetTestingModule();
    browser({ canInstall: true }).installer.offerOnce();
    expect(open).toHaveBeenCalledTimes(1);
  });
});
