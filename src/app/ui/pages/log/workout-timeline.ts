import {
  booleanAttribute,
  ChangeDetectionStrategy,
  Component,
  computed,
  input,
  output,
} from '@angular/core';
import { MatIconButton } from '@angular/material/button';
import { MatTooltip } from '@angular/material/tooltip';

import { UnitSystem } from '../../../domain/models/training';
import {
  ExerciseLogEntry,
  lastSetAt,
  loggableFromEntry,
  WorkoutLog,
} from '../../../domain/models/workout-log';
import { Fmt } from '../../format';
import { ListCard } from '../../layout/list-card';
import { SwipeRow } from '../../layout/swipe-row';
import { EditorTarget, SetRef } from './log-editor';
import { SetFormat } from './set-format';

interface SetRow {
  readonly index: number;
  readonly number: number;
  /** "8 × 60 kg" */
  readonly text: string;
  /** How long after the set before it this one was logged: "2:10". */
  readonly gap: string | null;
  /** The composer is changing this set. */
  readonly editing: boolean;
}

interface Block {
  readonly entry: ExerciseLogEntry;
  /** When its first set was logged: "6:02 PM". */
  readonly time: string | null;
  readonly note: string | null;
  readonly rows: readonly SetRow[];
  /** The composer is on this exercise's next set. */
  readonly next: boolean;
}

/** A rest longer than this isn't a rest: the timeline stops counting. */
const LONGEST_REST_SECONDS = 3600;

/**
 * A workout as it happened, top to bottom: each exercise in the order it
 * was started, its sets under it, and how long passed between sets logged
 * live. Tap a set to change it (the composer takes it), swipe it left to
 * remove it. Each exercise can take another set, or go altogether.
 *
 * A workout under way ends with "now": how long since the last set.
 */
@Component({
  selector: 'pch-workout-timeline',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ListCard, MatIconButton, MatTooltip, SwipeRow],
  template: `
    <ol class="timeline" aria-label="Exercises, in order">
      @for (b of blocks(); track b.entry.exerciseId) {
        <li
          class="block"
          [class.started]="b.rows.length > 0"
          [class.current]="b.next"
          animate.enter="arrive"
        >
          <span class="dot" aria-hidden="true"></span>
          <div class="head">
            <div class="titles">
              @if (b.time) {
                <span class="pch-label-medium muted">{{ b.time }}</span>
              }
              <h3 class="pch-title-medium">{{ b.entry.exerciseName }}</h3>
              @if (b.note) {
                <span class="pch-body-small muted">{{ b.note }}</span>
              }
            </div>
            <button
              matIconButton
              type="button"
              class="drop"
              matTooltip="Remove exercise"
              [attr.aria-label]="'Remove ' + b.entry.exerciseName"
              (click)="removeExercise.emit(b.entry)"
            >
              <span class="material-symbols-rounded" aria-hidden="true">delete</span>
            </button>
          </div>
          <pch-list-card>
            @for (r of b.rows; track r.index) {
              <pch-swipe-row
                removable
                animate.enter="arrive"
                (remove)="removeSet.emit({ entry: b.entry, index: r.index })"
              >
                <div class="set" [class.editing]="r.editing">
                  <button
                    type="button"
                    class="open"
                    [attr.aria-label]="'Edit set ' + r.number + ': ' + r.text"
                    [attr.aria-current]="r.editing ? 'true' : null"
                    (click)="editSet.emit({ entry: b.entry, index: r.index })"
                  >
                    <span class="number pch-label-large" aria-hidden="true">{{ r.number }}</span>
                    <span class="what pch-title-medium">{{ r.text }}</span>
                    @if (r.gap) {
                      <span class="gap pch-label-medium" title="Since the set before">
                        <span class="material-symbols-rounded" aria-hidden="true">timer</span>
                        {{ r.gap }}
                      </span>
                    }
                  </button>
                  <span class="pch-swipe-actions">
                    <button
                      matIconButton
                      type="button"
                      matTooltip="Remove set"
                      [attr.aria-label]="'Remove set ' + r.number + ' of ' + b.entry.exerciseName"
                      (click)="removeSet.emit({ entry: b.entry, index: r.index })"
                    >
                      <span class="material-symbols-rounded" aria-hidden="true">close</span>
                    </button>
                  </span>
                </div>
              </pch-swipe-row>
            }
            @if (b.next) {
              <div class="set upcoming pch-label-large">
                <span class="number" aria-hidden="true">{{ b.rows.length + 1 }}</span>
                Set {{ b.rows.length + 1 }} is up
              </div>
            } @else {
              <button
                type="button"
                class="set another pch-label-large"
                [attr.aria-label]="'Add set: ' + b.entry.exerciseName"
                (click)="addSet.emit(b.entry)"
              >
                <span class="number" aria-hidden="true"
                  ><span class="material-symbols-rounded">add</span></span
                >
                Add set
              </button>
            }
          </pch-list-card>
        </li>
      }
      @if (live()) {
        <li class="now pch-label-large" aria-live="off">
          <span class="dot" aria-hidden="true"></span>
          {{ nowText() }}
        </li>
      }
    </ol>
  `,
  styles: `
    :host {
      display: block;
    }
    ol {
      margin: 0;
      padding: 0;
      list-style: none;
    }
    h3 {
      margin: 0;
      overflow-wrap: anywhere;
    }
    .muted {
      color: var(--mat-sys-on-surface-variant);
    }

    /* The rail: a dot for each exercise, and a line on to the next. */
    .block,
    .now {
      position: relative;
      padding-inline-start: 32px;
    }
    .block {
      padding-bottom: 20px;
    }
    .block:not(:last-child)::before {
      content: '';
      position: absolute;
      top: 30px;
      bottom: -6px;
      inset-inline-start: 7px;
      width: 2px;
      border-radius: 1px;
      background: var(--mat-sys-outline-variant);
    }
    .dot {
      position: absolute;
      top: 10px;
      inset-inline-start: 0;
      box-sizing: border-box;
      width: 16px;
      height: 16px;
      border: 2px solid var(--mat-sys-outline);
      border-radius: 50%;
      background: var(--mat-sys-surface);
      transition:
        background-color var(--pch-duration-short) linear,
        box-shadow var(--pch-duration-short) linear;
    }
    .started .dot {
      border-color: var(--mat-sys-primary);
      background: var(--mat-sys-primary);
    }
    .current .dot {
      border-color: var(--mat-sys-primary);
      box-shadow: 0 0 0 4px color-mix(in srgb, var(--mat-sys-primary) 24%, transparent);
    }

    .head {
      display: flex;
      align-items: flex-start;
      gap: 4px;
      margin-bottom: 8px;
    }
    .titles {
      display: flex;
      flex: 1;
      flex-direction: column;
      gap: 2px;
      min-width: 0;
      padding-top: 6px;
    }
    .drop {
      flex: none;
      margin-inline-end: -8px;
      color: var(--mat-sys-on-surface-variant);
    }

    .set {
      display: flex;
      align-items: center;
      min-height: 52px;
      transition: background-color var(--pch-duration-short) linear;
    }
    .set.editing {
      background: var(--mat-sys-tertiary-container);
      color: var(--mat-sys-on-tertiary-container);
    }
    .open,
    .another {
      border: 0;
      background: none;
      color: inherit;
      text-align: start;
      cursor: pointer;
    }
    .open {
      display: flex;
      flex: 1;
      align-items: center;
      gap: 12px;
      min-width: 0;
      min-height: 52px;
      padding: 0 16px;
      font: inherit;
    }
    .open:hover,
    .another:hover {
      background: color-mix(
        in srgb,
        var(--mat-sys-on-surface) calc(var(--mat-sys-hover-state-layer-opacity) * 100%),
        transparent
      );
    }
    .open:focus-visible,
    .another:focus-visible {
      outline: 2px solid var(--mat-sys-primary);
      outline-offset: -2px;
    }
    .number {
      display: grid;
      flex: none;
      place-items: center;
      box-sizing: border-box;
      width: 28px;
      height: 28px;
      border-radius: 50%;
      background: var(--mat-sys-secondary-container);
      color: var(--mat-sys-on-secondary-container);
      font-variant-numeric: tabular-nums;
    }
    .editing .number {
      background: var(--mat-sys-tertiary);
      color: var(--mat-sys-on-tertiary);
    }
    .what {
      flex: 1;
      min-width: 0;
      font-variant-numeric: tabular-nums;
    }
    .gap {
      display: inline-flex;
      flex: none;
      align-items: center;
      gap: 2px;
      color: var(--mat-sys-on-surface-variant);
      font-variant-numeric: tabular-nums;
    }
    .editing .gap {
      color: inherit;
    }
    .gap .material-symbols-rounded {
      font-size: 16px;
    }

    /* Under the sets: the one that's up, or a way to add one. */
    .upcoming,
    .another {
      gap: 12px;
      width: 100%;
      min-height: 48px;
      padding: 0 16px;
      color: var(--mat-sys-primary);
    }
    .upcoming .number,
    .another .number {
      border: 1.5px dashed currentColor;
      background: none;
      color: inherit;
      font: var(--mat-sys-label-large);
    }
    .another {
      color: var(--mat-sys-on-surface-variant);
    }
    .another .number {
      border-style: solid;
      border-color: var(--mat-sys-outline-variant);
    }
    .another .material-symbols-rounded {
      font-size: 18px;
    }

    .now {
      display: flex;
      align-items: center;
      min-height: 36px;
      color: var(--mat-sys-on-surface-variant);
      font-variant-numeric: tabular-nums;
    }
    .now .dot {
      border-color: var(--mat-sys-primary);
      background: var(--mat-sys-primary);
    }

    @media (prefers-reduced-motion: no-preference) {
      .arrive {
        animation: arrive var(--pch-spring-spatial-default-duration)
          var(--pch-spring-spatial-default) backwards;
      }
      .now .dot {
        animation: pulse 2s var(--pch-ease-standard) infinite;
      }
    }
    @keyframes arrive {
      from {
        opacity: 0;
        transform: translateY(12px);
      }
    }
    @keyframes pulse {
      from {
        box-shadow: 0 0 0 0 color-mix(in srgb, var(--mat-sys-primary) 40%, transparent);
      }
      70%,
      to {
        box-shadow: 0 0 0 8px transparent;
      }
    }
  `,
})
export class WorkoutTimeline {
  readonly log = input.required<WorkoutLog>();
  readonly units = input.required<UnitSystem>();
  /** The set the composer is on, which the timeline marks. */
  readonly target = input<EditorTarget | null>(null);
  /** A line under an exercise's name ("Last time: …"), by exercise id. */
  readonly notes = input<ReadonlyMap<string, string>>(new Map());
  /** A workout under way: the timeline ends with "now", counted from `now`. */
  readonly live = input(false, { transform: booleanAttribute });
  readonly now = input<Date>();

  readonly editSet = output<SetRef>();
  readonly removeSet = output<SetRef>();
  /** Another set of this exercise is wanted. */
  readonly addSet = output<ExerciseLogEntry>();
  readonly removeExercise = output<ExerciseLogEntry>();

  /** How long after the set logged before it each timed set came, by `exerciseId|index`. */
  private readonly gaps = computed(() => {
    const timed = this.log()
      .entries.flatMap((e) =>
        e.sets.map((s, i) => ({ key: `${e.exerciseId}|${i}`, at: s.at?.getTime() })),
      )
      .filter((s): s is { key: string; at: number } => s.at !== undefined)
      .sort((a, b) => a.at - b.at);
    const gaps = new Map<string, string>();
    for (let i = 1; i < timed.length; i++) {
      const seconds = (timed[i].at - timed[i - 1].at) / 1000;
      if (seconds <= LONGEST_REST_SECONDS) gaps.set(timed[i].key, Fmt.clock(seconds));
    }
    return gaps;
  });

  protected readonly blocks = computed<Block[]>(() => {
    const units = this.units();
    const target = this.target();
    const notes = this.notes();
    const gaps = this.gaps();
    return this.log().entries.map((entry) => {
      const format = new SetFormat(loggableFromEntry(entry), units);
      const on = target?.exerciseId === entry.exerciseId ? target : null;
      const first = entry.sets.reduce<Date | null>(
        (min, s) => (s.at && (!min || s.at < min) ? s.at : min),
        null,
      );
      return {
        entry,
        time: first ? Fmt.time(first) : null,
        note: notes.get(entry.exerciseId) ?? (entry.sets.length === 0 ? 'No sets yet' : null),
        rows: entry.sets.map((set, index) => ({
          index,
          number: index + 1,
          text: format.describeSet(set),
          gap: gaps.get(`${entry.exerciseId}|${index}`) ?? null,
          editing: on?.index === index,
        })),
        next: on !== null && on.index === null,
      };
    });
  });

  /** What's happening now: resting since the last set, or about to do the first. */
  protected readonly nowText = computed(() => {
    const last = lastSetAt(this.log());
    const now = this.now();
    if (!last) return 'Ready for your first set';
    const seconds = now ? (now.getTime() - last.getTime()) / 1000 : -1;
    return seconds >= 0 && seconds <= LONGEST_REST_SECONDS
      ? `Resting · ${Fmt.clock(seconds)}`
      : 'Ready for the next set';
  });
}
