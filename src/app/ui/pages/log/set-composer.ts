import { booleanAttribute, ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { MatButton, MatIconButton } from '@angular/material/button';
import { MatTooltip } from '@angular/material/tooltip';

import { Stepper } from '../../layout/stepper';
import { ComposerView } from './log-editor';
import { SetDraft } from './set-format';

/**
 * The set being logged, docked at the bottom of a workout: which exercise
 * and set it is, last time's numbers to beat, a stepper for each number and
 * one big button that logs it. The numbers stay as they are for the next
 * set, so repeating one is a single tap.
 *
 * On a set already logged it's the same numbers with Save in place of Log,
 * and a way to remove the set or leave it alone.
 */
@Component({
  selector: 'pch-set-composer',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [MatButton, MatIconButton, MatTooltip, Stepper],
  host: { role: 'group', '[attr.aria-label]': 'heading()' },
  template: `
    <div class="top">
      <div class="titles" aria-live="polite">
        <span class="name pch-title-medium">{{ view().exerciseName }}</span>
        <span class="pch-body-medium muted">
          <span class="which" [class.editing]="view().editing">{{
            view().editing ? 'Editing set ' + view().number : 'Set ' + view().number
          }}</span>
          @if (view().hint; as hint) {
            <span> · {{ hint }}</span>
          }
        </span>
      </div>
      @if (view().editing) {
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
      @if (view().editing || closable()) {
        <button
          matIconButton
          type="button"
          [matTooltip]="view().editing ? 'Cancel' : 'Close'"
          [attr.aria-label]="view().editing ? 'Cancel editing' : 'Close'"
          (click)="closed.emit()"
        >
          <span class="material-symbols-rounded" aria-hidden="true">close</span>
        </button>
      }
    </div>
    <div class="steppers">
      @for (s of view().steppers; track s.key) {
        <pch-stepper
          [label]="s.label"
          [unit]="s.unit"
          [value]="s.value"
          [step]="s.step"
          [min]="s.min"
          [max]="s.max"
          [format]="s.format"
          [parse]="s.parse"
          (valueChange)="changed.emit({ key: s.key, value: $event })"
        />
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
      {{ view().editing ? 'Save set' : 'Log set ' + view().number }}
    </button>
  `,
  styles: `
    :host {
      display: flex;
      flex-direction: column;
      gap: 12px;
    }
    .top {
      display: flex;
      align-items: center;
      gap: 4px;
      min-height: 48px;
    }
    .titles {
      display: flex;
      flex: 1;
      flex-direction: column;
      min-width: 0;
    }
    .name,
    .muted {
      overflow: hidden;
      white-space: nowrap;
      text-overflow: ellipsis;
    }
    .muted {
      color: var(--mat-sys-on-surface-variant);
    }
    .which {
      color: var(--mat-sys-primary);
      font-weight: 600;
    }
    .which.editing {
      color: var(--mat-sys-tertiary);
    }
    .steppers {
      display: grid;
      grid-auto-columns: minmax(0, 1fr);
      grid-auto-flow: column;
      gap: 12px;
    }
    /* One number alone doesn't need the whole width. */
    .steppers:has(> :only-child) {
      grid-auto-columns: minmax(0, 240px);
      justify-content: center;
    }
    .commit {
      --mat-button-filled-container-height: 56px;
      --mat-button-filled-container-shape: 28px;
      width: 100%;
      font: var(--mat-sys-title-medium);
    }
    .commit .material-symbols-rounded {
      margin-inline-end: 8px;
    }
  `,
})
export class SetComposer {
  readonly view = input.required<ComposerView>();
  /** A change is being saved: hold further taps. */
  readonly busy = input(false);
  /** Offer a close button when not changing a set (a finished workout's composer). */
  readonly closable = input(false, { transform: booleanAttribute });

  readonly changed = output<{ key: keyof SetDraft; value: number }>();
  readonly commit = output<void>();
  /** Leave the set being changed as it is, or put the composer away. */
  readonly closed = output<void>();
  /** Remove the set being changed. */
  readonly remove = output<void>();

  protected heading(): string {
    const v = this.view();
    return `${v.exerciseName}, ${v.editing ? 'editing set' : 'set'} ${v.number}`;
  }
}
