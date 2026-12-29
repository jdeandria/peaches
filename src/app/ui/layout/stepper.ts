import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { MatIconButton } from '@angular/material/button';

import { parseNumber } from '../expressive/dial';

/** `value` moved one `step` up or down, landing on a multiple of the step. */
export function stepped(value: number, step: number, direction: 1 | -1): number {
  const at = value / step;
  const next = direction > 0 ? Math.floor(at + 1e-9) + 1 : Math.ceil(at - 1e-9) - 1;
  return Math.round(next * step * 100) / 100;
}

/**
 * A number set with − and + (MD3 style: an outlined minus, a tonal plus),
 * or typed: tap it and it's a field. The buttons move it to the next
 * multiple of `step` within `min` and `max`; typing takes any value in
 * that range. `format` shows it and `parse` reads it back.
 */
@Component({
  selector: 'pch-stepper',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [MatIconButton],
  host: { role: 'group', '[attr.aria-label]': 'label()' },
  template: `
    <span class="label pch-label-medium" aria-hidden="true">
      {{ label() }}
      @if (unit()) {
        <span class="unit">{{ unit() }}</span>
      }
    </span>
    <span class="row">
      <button
        matIconButton
        type="button"
        class="minus"
        [disabled]="value() <= min()"
        [attr.aria-label]="'Less ' + label().toLowerCase()"
        (click)="change(-1)"
      >
        <span class="material-symbols-rounded" aria-hidden="true">remove</span>
      </button>
      <input
        #field
        class="value"
        type="text"
        inputmode="decimal"
        autocomplete="off"
        enterkeyhint="done"
        placeholder="–"
        [value]="shown()"
        [attr.aria-label]="unit() ? label() + ' in ' + unit() : label()"
        (focus)="field.select()"
        (change)="typed(field)"
        (keydown.enter)="field.blur()"
      />
      <button
        matIconButton
        type="button"
        class="plus"
        [disabled]="value() >= max()"
        [attr.aria-label]="'More ' + label().toLowerCase()"
        (click)="change(1)"
      >
        <span class="material-symbols-rounded" aria-hidden="true">add</span>
      </button>
    </span>
  `,
  styles: `
    :host {
      display: flex;
      flex-direction: column;
      gap: 4px;
      min-width: 0;
    }
    .label {
      color: var(--mat-sys-on-surface-variant);
      text-align: center;
      letter-spacing: 0.4px;
    }
    .unit::before {
      content: '· ';
    }
    .row {
      display: flex;
      align-items: center;
      gap: 4px;
      padding: 4px;
      border-radius: 28px;
      background: var(--mat-sys-surface-container-highest);
    }
    button[matIconButton] {
      --mat-icon-button-state-layer-size: 40px;
      flex: none;
      padding: 8px;
    }
    .minus {
      background: var(--mat-sys-surface-container-lowest);
    }
    .plus {
      background: var(--mat-sys-secondary-container);
      color: var(--mat-sys-on-secondary-container);
    }
    .minus:disabled,
    .plus:disabled {
      background: transparent;
    }
    .value {
      flex: 1;
      width: 0;
      min-width: 0;
      height: 40px;
      padding: 0;
      border: 0;
      border-radius: 20px;
      outline: none;
      background: none;
      color: var(--mat-sys-on-surface);
      font: var(--mat-sys-headline-small);
      font-variant-numeric: tabular-nums;
      text-align: center;
    }
    .value::placeholder {
      color: var(--mat-sys-on-surface-variant);
      opacity: 0.7;
    }
    .value:focus-visible {
      background: var(--mat-sys-surface-container-lowest);
      box-shadow: inset 0 0 0 2px var(--mat-sys-primary);
    }
  `,
})
export class Stepper {
  readonly label = input.required<string>();
  readonly value = input.required<number>();
  readonly step = input(1);
  readonly min = input(0);
  readonly max = input(9999);
  /** Shown after the label ("kg"), and read with it. */
  readonly unit = input('');
  /** The number as it's shown and typed; an empty string shows a dash. */
  readonly format = input<(v: number) => string>(String);
  /** Reads typed text back (the inverse of `format`); null if it isn't a value. */
  readonly parse = input<(text: string) => number | null>(parseNumber);
  readonly valueChange = output<number>();

  protected readonly shown = computed(() => this.format()(this.value()));

  protected change(direction: 1 | -1): void {
    const next = this.clamp(stepped(this.value(), this.step(), direction));
    if (next !== this.value()) this.valueChange.emit(next);
  }

  /** Takes what was typed, if it's a number; either way the field shows the value again. */
  protected typed(field: HTMLInputElement): void {
    const parsed = this.parse()(field.value);
    const next = parsed === null || parsed < 0 ? null : this.clamp(parsed);
    if (next !== null && next !== this.value()) this.valueChange.emit(next);
    field.value = this.format()(next ?? this.value());
  }

  private clamp(v: number): number {
    return Math.min(this.max(), Math.max(this.min(), v));
  }
}
