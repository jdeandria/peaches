import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { MatButton } from '@angular/material/button';
import {
  MAT_DIALOG_DATA,
  MatDialogActions,
  MatDialogClose,
  MatDialogContent,
  MatDialogTitle,
} from '@angular/material/dialog';

import { InstallGuide } from '../../state/pwa';

interface Guide {
  /** Where the app ends up. */
  readonly lead: string;
  /** What to do, in order. `**bold**` marks what to look for on screen. */
  readonly steps: readonly string[];
  /** The first step is the Share button: show what it looks like. */
  readonly share?: boolean;
  /** For when the steps do not work here. */
  readonly note?: string;
}

const IOS_STEPS = [
  'Tap **Share**, in the toolbar or under **•••**',
  'Scroll down and tap **Add to Home Screen**',
  'Tap **Add**',
];

export const INSTALL_GUIDES: Readonly<Record<InstallGuide, Guide>> = {
  'ios-safari': {
    lead: 'Add Peaches to your Home Screen to open it full screen, like any other app.',
    steps: IOS_STEPS,
    share: true,
  },
  'ios-other': {
    lead: 'Add Peaches to your Home Screen to open it full screen, like any other app.',
    steps: IOS_STEPS,
    share: true,
    note: 'No Add to Home Screen? Open this page in Safari and try there.',
  },
  'mac-safari': {
    lead: 'Add Peaches to your Dock to open it in its own window, like any other app.',
    steps: ['Open the **File** menu', 'Choose **Add to Dock…**', 'Click **Add**'],
  },
  'android-firefox': {
    lead: 'Add Peaches to your home screen to open it full screen, like any other app.',
    steps: ['Tap the **⋮** menu', 'Tap **Install**, or **Add app to Home screen**', 'Tap **Add**'],
  },
};

/** Splits `a **b** c` into plain and bold runs. */
function runs(step: string): { readonly text: string; readonly bold: boolean }[] {
  return step
    .split('**')
    .map((text, i) => ({ text, bold: i % 2 === 1 }))
    .filter((run) => run.text !== '');
}

/**
 * How to install the app in a browser that has no install prompt (Safari,
 * every browser on iOS, Firefox on Android): the three taps it takes.
 */
@Component({
  selector: 'pch-install-dialog',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [MatButton, MatDialogActions, MatDialogClose, MatDialogContent, MatDialogTitle],
  template: `<h2 mat-dialog-title>Install Peaches</h2>
    <mat-dialog-content>
      <p class="lead pch-body-medium">{{ guide.lead }}</p>
      <ol>
        @for (step of steps; track $index) {
          <li>
            <span class="n" aria-hidden="true">{{ $index + 1 }}</span>
            <span class="pch-body-large">
              @for (run of step; track $index) {
                <span [class.look-for]="run.bold">{{ run.text }}</span>
              }
            </span>
            @if (guide.share && $index === 0) {
              <svg class="share" viewBox="0 0 24 24" aria-hidden="true">
                <path
                  d="M12 15V3.5M8 7l4-4 4 4M7 10.5H6a1.5 1.5 0 0 0-1.5 1.5v7A1.5 1.5 0 0 0 6 20.5h12a1.5 1.5 0 0 0 1.5-1.5v-7a1.5 1.5 0 0 0-1.5-1.5h-1"
                />
              </svg>
            }
          </li>
        }
      </ol>
      @if (guide.note) {
        <p class="note pch-body-medium">{{ guide.note }}</p>
      }
    </mat-dialog-content>
    <mat-dialog-actions align="end">
      <button matButton="filled" type="button" mat-dialog-close cdkFocusInitial>Got it</button>
    </mat-dialog-actions>`,
  styles: `
    p {
      margin: 0;
      color: var(--mat-sys-on-surface-variant);
    }
    ol {
      display: grid;
      gap: 12px;
      margin: 20px 0 0;
      padding: 0;
      list-style: none;
    }
    li {
      display: grid;
      grid-template-columns: 32px 1fr auto;
      align-items: center;
      gap: 12px;
      color: var(--mat-sys-on-surface);
    }
    .n {
      display: grid;
      place-items: center;
      width: 32px;
      height: 32px;
      border-radius: 50%;
      font: var(--mat-sys-label-large);
      background: var(--mat-sys-primary-container);
      color: var(--mat-sys-on-primary-container);
    }
    /* What to look for on screen. */
    .look-for {
      font-weight: 600;
    }
    .share {
      width: 24px;
      height: 24px;
      fill: none;
      stroke: var(--mat-sys-primary);
      stroke-width: 1.75;
      stroke-linecap: round;
      stroke-linejoin: round;
    }
    .note {
      margin-top: 20px;
    }
  `,
})
export class InstallDialog {
  protected readonly guide = INSTALL_GUIDES[inject<InstallGuide>(MAT_DIALOG_DATA)];
  protected readonly steps = this.guide.steps.map(runs);
}
