import {
  booleanAttribute,
  ChangeDetectionStrategy,
  Component,
  computed,
  input,
  output,
} from '@angular/core';
import { MatButton, MatIconButton } from '@angular/material/button';
import { MatTooltip } from '@angular/material/tooltip';

import { Dial } from '../../expressive/dial';
import { EditorView } from './log-editor';
import { DialSpec } from './set-format';

/**
 * A set, open on the timeline where it sits: its number, last time's set
 * to beat, its numbers on dials (two reading as one quantity, 8 × 60 or
 * 1 : 30, or one with its unit beside it) and one button that logs it.
 * The dials stay where they are for the next set, so repeating one is a
 * single tap.
 *
 * On a set already logged it's the same dials with Save in place of Log,
 * and a way to remove the set or leave it alone.
 */
@Component({
  selector: 'pch-set-editor',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Dial, MatButton, MatIconButton, MatTooltip],
  host: {
    role: 'group',
    '[attr.aria-label]': 'heading()',
    '[class.editing]': 'editing()',
  },
  template: `
    <div class="top">
      <span class="number pch-label-large" aria-hidden="true">{{ view().number }}</span>
      <div class="titles" aria-live="polite">
        <span class="which pch-title-small">{{
          editing() ? 'Editing set ' + view().number : 'Set ' + view().number
        }}</span>
        @if (view().hint; as hint) {
          <span class="hint pch-body-small">{{ hint }}</span>
        }
      </div>
      @if (editing()) {
        <button
          matIconButton
          type="button"
          matTooltip="Remove set"
          [attr.aria-label]="'Remove set ' + view().number"
          (click)="remove.emit()"
        >
          <span class="material-symbols-rounded" aria-hidden="true">delete</span>
        </button>
      }
      @if (editing() || closable()) {
        <button
          matIconButton
          type="button"
          [matTooltip]="editing() ? 'Cancel' : 'Close'"
          [attr.aria-label]="editing() ? 'Cancel editing' : 'Close'"
          (click)="closed.emit()"
        >
          <span class="material-symbols-rounded" aria-hidden="true">close</span>
        </button>
      }
    </div>
    <div class="dials" [class.single]="view().dials.length === 1">
      @for (d of view().dials; track d.key; let first = $first) {
        @if (!first && view().joiner; as joiner) {
          <span class="joiner" [class.word]="joiner === 'in'" aria-hidden="true">{{ joiner }}</span>
        }
        <div class="dial-column" [class.end]="!first">
          @if (view().dials.length > 1) {
            <span class="unit pch-label-large" aria-hidden="true">{{ d.unit }}</span>
          }
          <pch-dial
            [side]="first ? 'start' : 'end'"
            [label]="d.label"
            [unit]="d.unit"
            [step]="d.step"
            [max]="d.max"
            [format]="d.format"
            [parse]="d.parse"
            [value]="d.value"
            [ghost]="d.ghost"
            [wheel]="false"
            (valueChange)="turn.emit({ dial: d, value: $event })"
          />
        </div>
        @if (view().dials.length === 1) {
          <span class="unit solo pch-headline-small" aria-hidden="true">{{ d.unit }}</span>
        }
      }
    </div>
    <button
      matButton="filled"
      type="button"
      class="commit"
      [disabled]="!view().valid || busy()"
      (click)="commit.emit()"
    >
      <span class="material-symbols-rounded" aria-hidden="true">check</span>
      {{ editing() ? 'Save set' : 'Log set ' + view().number }}
    </button>
  `,
  styles: `
    :host {
      --tint: var(--mat-sys-primary);
      display: flex;
      flex-direction: column;
      gap: 4px;
      padding: 4px 12px 12px;
      /* Clear of the page's edges, and the tab bar, when scrolled to. */
      scroll-margin-block: 96px;
      background: color-mix(in srgb, var(--tint) 8%, transparent);
    }
    :host(.editing) {
      --tint: var(--mat-sys-tertiary);
    }
    .top {
      display: flex;
      align-items: center;
      gap: 4px;
      min-height: 48px;
      padding-inline-start: 4px;
    }
    .number {
      display: grid;
      flex: none;
      place-items: center;
      width: 28px;
      height: 28px;
      margin-inline-end: 8px;
      border-radius: 50%;
      background: var(--tint);
      color: var(--mat-sys-on-primary);
      font-variant-numeric: tabular-nums;
    }
    :host(.editing) .number {
      color: var(--mat-sys-on-tertiary);
    }
    .titles {
      display: flex;
      flex: 1;
      flex-direction: column;
      min-width: 0;
    }
    .which {
      color: var(--tint);
    }
    .hint {
      overflow: hidden;
      color: var(--mat-sys-on-surface-variant);
      white-space: nowrap;
      text-overflow: ellipsis;
    }
    button[matIconButton] {
      flex: none;
      color: var(--mat-sys-on-surface-variant);
    }

    .dials {
      --pch-dial-height: 160px;
      display: flex;
      align-items: flex-end;
    }
    .dial-column {
      display: flex;
      flex: 1;
      flex-direction: column;
      min-width: 0;
    }
    /* One dial: its rim just past the middle, the unit reading on from it. */
    .single .dial-column {
      flex: 0 0 calc(50% + 24px);
    }
    .unit {
      color: var(--mat-sys-on-surface-variant);
    }
    .solo {
      display: grid;
      align-items: center;
      height: var(--pch-dial-height);
      padding-inline-start: 4px;
    }
    /* Each dial's unit sits over its number, towards the middle. */
    .dial-column .unit {
      padding-inline-end: 22px;
      text-align: end;
      text-transform: uppercase;
      letter-spacing: 1px;
    }
    .dial-column.end .unit {
      padding-inline: 22px 0;
      text-align: start;
    }
    .joiner {
      display: grid;
      flex: none;
      place-items: center;
      width: 20px;
      height: var(--pch-dial-height);
      color: var(--mat-sys-on-surface-variant);
      font: var(--mat-sys-headline-small);
      text-align: center;
    }
    .joiner.word {
      font: var(--mat-sys-label-large);
    }

    .commit {
      --mat-button-filled-container-height: 52px;
      --mat-button-filled-container-shape: 26px;
      width: 100%;
      margin-top: 4px;
      font: var(--mat-sys-title-medium);
    }
    :host(.editing) .commit:not(:disabled) {
      --mat-button-filled-container-color: var(--mat-sys-tertiary);
      --mat-button-filled-label-text-color: var(--mat-sys-on-tertiary);
    }
    .commit .material-symbols-rounded {
      margin-inline-end: 8px;
    }
  `,
})
export class SetEditor {
  readonly view = input.required<EditorView>();
  /** A change is being saved: hold further taps. */
  readonly busy = input(false);
  /** Offer a close button on a new set too (a finished workout's). */
  readonly closable = input(false, { transform: booleanAttribute });

  /** A dial was turned. */
  readonly turn = output<{ dial: DialSpec; value: number }>();
  readonly commit = output<void>();
  /** Leave the set being changed as it is, or put the new one away. */
  readonly closed = output<void>();
  /** Remove the set being changed. */
  readonly remove = output<void>();

  /** Changing a set already logged, rather than logging the next. */
  protected readonly editing = computed(() => this.view().index !== null);

  protected heading(): string {
    const v = this.view();
    return `${v.exerciseName}, ${this.editing() ? 'editing set' : 'set'} ${v.number}`;
  }
}
