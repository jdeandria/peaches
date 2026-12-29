import { Directionality } from '@angular/cdk/bidi';
import {
  afterRenderEffect,
  ChangeDetectionStrategy,
  Component,
  computed,
  ElementRef,
  inject,
  input,
  output,
  viewChild,
} from '@angular/core';

import { addDays, dayOf, daysBetween, LocalDate } from '../../domain/core/local-date';
import { ReducedMotion } from '../core/motion';
import { Fmt } from '../format';

interface StripDay {
  readonly date: LocalDate;
  /** "Mon" */
  readonly weekday: string;
  /** Day of the month. */
  readonly number: number;
  /** "Oct", before the first day shown of each month. */
  readonly month: string | null;
  readonly today: boolean;
  readonly marked: boolean;
  /** "Monday, October 12, today, workout logged" */
  readonly name: string;
}

/**
 * A row of days to pick one from, scrolling sideways: each day from
 * `from` to `to`, oldest first, a month's name where it starts. The day
 * picked is filled and kept in the middle of the row, so the days either
 * side of it are in reach; days in `marked` carry a dot (something
 * happened then).
 *
 * A radio group: one tab stop, arrow keys move and pick, Home and End go
 * to the first and last day.
 */
@Component({
  selector: 'pch-day-strip',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div #track class="track" role="radiogroup" [attr.aria-label]="label()">
      @for (d of days(); track d.date) {
        @if (d.month) {
          <span class="month pch-label-medium" aria-hidden="true">{{ d.month }}</span>
        }
        <button
          type="button"
          role="radio"
          class="day"
          [class.selected]="d.date === selected()"
          [class.today]="d.today"
          [attr.aria-checked]="d.date === selected()"
          [attr.aria-label]="d.name"
          [attr.tabindex]="d.date === selected() ? 0 : -1"
          [attr.data-date]="d.date"
          (click)="pick(d.date)"
          (keydown)="onKeydown($event)"
        >
          <span class="weekday pch-label-medium">{{ d.weekday }}</span>
          <span class="number pch-title-medium">{{ d.number }}</span>
          <span class="mark" [class.on]="d.marked"></span>
        </button>
      }
    </div>
  `,
  styles: `
    :host {
      display: block;
      /* Edge to edge: days slide under the page's gutters. */
      margin-inline: calc(-1 * var(--pch-gutter, 16px));
    }
    .track {
      display: flex;
      align-items: stretch;
      gap: 4px;
      padding: 4px var(--pch-gutter, 16px);
      overflow-x: auto;
      overscroll-behavior-x: contain;
      scrollbar-width: none;
    }
    .track::-webkit-scrollbar {
      display: none;
    }
    /* With a mouse there is nothing to swipe: a slim scrollbar while over it. */
    @media (hover: hover) and (pointer: fine) {
      .track {
        padding-bottom: 8px;
        scrollbar-color: transparent transparent;
        scrollbar-width: thin;
      }
      .track:hover,
      .track:focus-within {
        scrollbar-color: var(--mat-sys-outline-variant) transparent;
      }
      .track::-webkit-scrollbar {
        display: block;
        height: 6px;
      }
    }
    .month {
      display: grid;
      flex: none;
      place-items: center;
      padding-inline: 8px 4px;
      color: var(--mat-sys-on-surface-variant);
      letter-spacing: 1px;
      text-transform: uppercase;
    }
    .month:not(:first-child) {
      margin-inline-start: 4px;
      border-inline-start: 1px solid var(--mat-sys-outline-variant);
      padding-inline-start: 12px;
    }
    .day {
      position: relative;
      display: flex;
      flex: none;
      flex-direction: column;
      align-items: center;
      gap: 2px;
      width: 48px;
      padding: 8px 0 6px;
      border: 0;
      border-radius: 24px;
      background: none;
      color: var(--mat-sys-on-surface);
      font: inherit;
      cursor: pointer;
      -webkit-tap-highlight-color: transparent;
      transition:
        background-color var(--pch-duration-short, 150ms) linear,
        color var(--pch-duration-short, 150ms) linear;
    }
    .weekday {
      color: var(--mat-sys-on-surface-variant);
    }
    .number {
      font-variant-numeric: tabular-nums;
    }
    .today {
      color: var(--mat-sys-primary);
    }
    .today .weekday {
      color: inherit;
    }
    .mark {
      width: 6px;
      height: 6px;
      border-radius: 50%;
    }
    .mark.on {
      background: var(--mat-sys-outline);
    }
    .day.selected {
      background: var(--mat-sys-primary);
      color: var(--mat-sys-on-primary);
    }
    .day.selected .weekday {
      color: inherit;
    }
    .day.selected .mark.on {
      background: currentColor;
    }
    @media (hover: hover) {
      .day:not(.selected):hover {
        background: color-mix(in srgb, var(--mat-sys-on-surface) 8%, transparent);
      }
    }
    .day:focus-visible {
      outline: 2px solid var(--mat-sys-primary);
      outline-offset: 2px;
    }
  `,
})
export class DayStrip {
  /** The first day shown. */
  readonly from = input.required<LocalDate>();
  /** The last day shown, and "today". */
  readonly to = input.required<LocalDate>();
  readonly selected = input.required<LocalDate>();
  /** Days with something on them. */
  readonly marked = input<ReadonlySet<LocalDate>>(new Set());
  /** What a marked day is said to have. */
  readonly markedText = input('workout logged');
  readonly label = input('Day');

  /** A day was picked by the person (not set from outside). */
  readonly selectedChange = output<LocalDate>();

  private readonly track = viewChild.required<ElementRef<HTMLElement>>('track');
  private readonly reduced = inject(ReducedMotion).reduced;
  private readonly dir = inject(Directionality);

  protected readonly days = computed<StripDay[]>(() => {
    const from = this.from();
    const to = this.to();
    const marked = this.marked();
    const count = Math.max(0, daysBetween(from, to)) + 1;
    return Array.from({ length: count }, (_, i): StripDay => {
      const date = addDays(from, i);
      const number = dayOf(date);
      const today = date === to;
      return {
        date,
        weekday: Fmt.weekday(date),
        number,
        month: i === 0 || number === 1 ? Fmt.month(date) : null,
        today,
        marked: marked.has(date),
        name: [
          Fmt.headerDay(date),
          ...(today ? ['today'] : []),
          ...(marked.has(date) ? [this.markedText()] : []),
        ].join(', '),
      };
    });
  });

  constructor() {
    // Keep the day picked in the middle of the row.
    let first = true;
    afterRenderEffect(() => {
      const selected = this.selected();
      this.days();
      const track = this.track().nativeElement;
      const day = track.querySelector<HTMLElement>(`[data-date="${selected}"]`);
      if (!day) return;
      const middle = day.offsetLeft - track.offsetLeft - (track.clientWidth - day.offsetWidth) / 2;
      track.scrollTo?.({ left: middle, behavior: first || this.reduced() ? 'auto' : 'smooth' });
      first = false;
    });
  }

  protected pick(date: LocalDate): void {
    if (date !== this.selected()) this.selectedChange.emit(date);
  }

  protected onKeydown(e: KeyboardEvent): void {
    const forward = this.dir.value === 'rtl' ? 'ArrowLeft' : 'ArrowRight';
    const back = this.dir.value === 'rtl' ? 'ArrowRight' : 'ArrowLeft';
    const days = this.days();
    const at = days.findIndex((d) => d.date === this.selected());
    const to =
      e.key === forward
        ? at + 1
        : e.key === back
          ? at - 1
          : e.key === 'Home'
            ? 0
            : e.key === 'End'
              ? days.length - 1
              : null;
    if (to === null) return;
    e.preventDefault();
    const day = days[Math.min(days.length - 1, Math.max(0, to))];
    if (!day) return;
    this.pick(day.date);
    // Focus follows the pick, as in any radio group.
    this.track()
      .nativeElement.querySelector<HTMLElement>(`[data-date="${day.date}"]`)
      ?.focus({ preventScroll: true });
  }
}
