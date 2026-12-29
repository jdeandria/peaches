import { NgTemplateOutlet } from '@angular/common';
import {
  afterRenderEffect,
  ChangeDetectionStrategy,
  Component,
  computed,
  ElementRef,
  inject,
  input,
} from '@angular/core';
import { MatIconButton } from '@angular/material/button';
import { MatTooltip } from '@angular/material/tooltip';

import {
  entryStartIn,
  ExerciseLogEntry,
  lastSetAt,
  loggableFromEntry,
  LONGEST_GAP_SECONDS,
} from '../../../domain/models/workout-log';
import { ReducedMotion } from '../../core/motion';
import { Fmt } from '../../format';
import { ListCard } from '../../layout/list-card';
import { SwipeRow } from '../../layout/swipe-row';
import { LogEditor } from './log-editor';
import { SetEditor } from './set-editor';
import { SetFormat } from './set-format';

interface SetRow {
  readonly index: number;
  readonly number: number;
  /** "8 × 60 kg" */
  readonly text: string;
  /** How long after the set before it this one was logged: "2:10". */
  readonly gap: string | null;
  /** This set is open, being changed. */
  readonly editing: boolean;
}

interface Block {
  readonly id: string;
  readonly name: string;
  /** Null for an exercise just picked, until its first set is in. */
  readonly entry: ExerciseLogEntry | null;
  /** When its first set was logged: "6:02 PM". */
  readonly time: string | null;
  readonly note: string | null;
  readonly rows: readonly SetRow[];
  /** This exercise's next set is open. */
  readonly next: boolean;
  /** One of its sets is open, new or being changed. */
  readonly open: boolean;
}

/** A rest longer than this isn't a rest: the timeline stops counting. */

/**
 * A day's log as it happened, top to bottom, and the one place it's
 * edited: each exercise in the order it was started, with the time it
 * started (tap it to correct it), its sets under it, and how long passed
 * between sets logged as they happened.
 *
 * One set is open at a time, where it sits: its numbers on dials, with
 * the button that logs or saves it (`SetEditor`). Tap a logged set and it
 * opens in place; Add set under an exercise opens its next one. Swipe a
 * set left to remove it. An exercise picked but not done yet shows at the
 * end with its first set open. The open set is kept in view.
 *
 * What's open, and every change, is the `LogEditor`'s. Given the time
 * (`now`), today's timeline ends with how long since the last set, for
 * an hour after it.
 */
@Component({
  selector: 'pch-workout-timeline',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ListCard, MatIconButton, MatTooltip, NgTemplateOutlet, SetEditor, SwipeRow],
  template: `
    <ng-template #open>
      @if (editor().view(); as v) {
        <pch-set-editor
          animate.enter="unfold"
          [view]="v"
          [busy]="editor().busy()"
          (turn)="editor().turn($event.dial, $event.value)"
          (commit)="editor().commit()"
          (closed)="editor().close()"
          (remove)="editor().removeEditing()"
        />
      }
    </ng-template>

    <ol class="timeline" [attr.aria-label]="label()">
      @for (b of blocks(); track b.id) {
        <li
          class="block"
          [class.started]="b.rows.length > 0"
          [class.current]="b.open"
          animate.enter="arrive"
        >
          <span class="dot" aria-hidden="true"></span>
          <div class="head">
            <div class="titles">
              @if (b.entry; as entry) {
                <button
                  type="button"
                  class="time pch-label-large"
                  [attr.aria-label]="
                    b.time
                      ? b.name + ', started ' + b.time + ': change the time'
                      : b.name + ': set the time it started'
                  "
                  (click)="editor().retime(entry)"
                >
                  {{ b.time ?? 'Set time' }}
                </button>
              }
              <h3 class="pch-title-medium">{{ b.name }}</h3>
              @if (b.note) {
                <span class="pch-body-small muted">{{ b.note }}</span>
              }
            </div>
            @if (b.entry; as entry) {
              <button
                matIconButton
                type="button"
                class="drop"
                matTooltip="Remove exercise"
                [attr.aria-label]="'Remove ' + b.name"
                (click)="editor().removeExercise(entry)"
              >
                <span class="material-symbols-rounded" aria-hidden="true">delete</span>
              </button>
            }
          </div>
          <pch-list-card>
            @if (b.entry; as entry) {
              @for (r of b.rows; track r.index) {
                @if (r.editing) {
                  <ng-container [ngTemplateOutlet]="open" />
                } @else {
                  <pch-swipe-row
                    removable
                    animate.enter="arrive"
                    (remove)="editor().removeSet({ entry, index: r.index })"
                  >
                    <div class="set">
                      <button
                        type="button"
                        class="open"
                        [attr.data-set]="b.id + '|' + r.index"
                        [attr.aria-label]="'Edit set ' + r.number + ': ' + r.text"
                        (click)="editor().edit({ entry, index: r.index })"
                      >
                        <span class="number pch-label-large" aria-hidden="true">{{
                          r.number
                        }}</span>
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
                          [attr.aria-label]="'Remove set ' + r.number + ' of ' + b.name"
                          (click)="editor().removeSet({ entry, index: r.index })"
                        >
                          <span class="material-symbols-rounded" aria-hidden="true">close</span>
                        </button>
                      </span>
                    </div>
                  </pch-swipe-row>
                }
              }
            }
            @if (b.next) {
              <ng-container [ngTemplateOutlet]="open" />
            } @else if (b.entry; as entry) {
              <button
                type="button"
                class="set another pch-label-large"
                [attr.aria-label]="'Add set: ' + b.name"
                (click)="editor().aim(entry)"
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
      @if (nowText(); as resting) {
        <li class="now pch-label-large" aria-live="off">
          <span class="dot" aria-hidden="true"></span>
          {{ resting }}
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
      align-items: flex-start;
      gap: 2px;
      min-width: 0;
      padding-top: 6px;
    }
    /* When the exercise started: tap to correct it. */
    .time {
      min-height: 24px;
      margin: -2px -8px;
      padding: 2px 8px;
      border: 0;
      border-radius: 12px;
      background: none;
      color: var(--mat-sys-primary);
      font-variant-numeric: tabular-nums;
      cursor: pointer;
      -webkit-tap-highlight-color: transparent;
    }
    .time:focus-visible {
      outline: 2px solid var(--mat-sys-primary);
    }
    @media (hover: hover) {
      .time:hover {
        background: color-mix(in srgb, var(--mat-sys-primary) 8%, transparent);
      }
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
    .gap .material-symbols-rounded {
      font-size: 16px;
    }

    /* Under the sets, when the open one is elsewhere: a way to add one. */
    .another {
      gap: 12px;
      width: 100%;
      min-height: 48px;
      padding: 0 16px;
      color: var(--mat-sys-on-surface-variant);
    }
    .another .number {
      border: 1.5px solid var(--mat-sys-outline-variant);
      background: none;
      color: inherit;
      font: var(--mat-sys-label-large);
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
      .unfold {
        animation: unfold var(--pch-spring-effects-default-duration, 200ms) linear backwards;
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
    @keyframes unfold {
      from {
        opacity: 0;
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
  /** What's open and every change to the workout; its `log` is the one shown. */
  readonly editor = input.required<LogEditor>();
  /** What the list is called, where a page shows more than one workout. */
  readonly label = input('Exercises, in order');
  /** The time, ticking: today's timeline counts the rest since the last set from it. */
  readonly now = input<Date>();

  private readonly host: ElementRef<HTMLElement> = inject(ElementRef);
  private readonly reduced = inject(ReducedMotion).reduced;

  private readonly entries = computed(() => this.editor().log()?.entries ?? []);

  /** Which set is open, as the row it replaces is named (`data-set`), or null. */
  private readonly openKey = computed(() => {
    const view = this.editor().view();
    return view && `${view.exerciseId}|${view.index ?? 'new'}`;
  });

  constructor() {
    // Keep the open set in view, and the keyboard on the timeline, as it moves:
    // to another set, or down a row as sets are logged above it.
    let before: string | null | undefined;
    afterRenderEffect(() => {
      this.editor().setKey();
      const key = this.openKey();
      const first = before === undefined;
      const was = before;
      before = key;
      const root = this.host.nativeElement;
      const open = root.querySelector<HTMLElement>('pch-set-editor');
      open?.scrollIntoView?.({
        block: 'nearest',
        behavior: first || this.reduced() ? 'auto' : 'smooth',
      });
      if (first || key === was) return;
      // The row tapped, or the editor closed, took the focus with it.
      const active = document.activeElement;
      if (active && active !== document.body && active.isConnected) return;
      const next =
        open?.querySelector<HTMLElement>('[role=slider]') ??
        root.querySelector<HTMLElement>(`[data-set="${CSS.escape(was ?? '')}"]`);
      next?.focus({ preventScroll: true });
    });
  }

  /** How long after the set logged before it each timed set came, by `exerciseId|index`. */
  private readonly gaps = computed(() => {
    const timed = this.entries()
      .flatMap((e) => e.sets.map((s, i) => ({ key: `${e.exerciseId}|${i}`, at: s.at?.getTime() })))
      .filter((s): s is { key: string; at: number } => s.at !== undefined)
      .sort((a, b) => a.at - b.at);
    const gaps = new Map<string, string>();
    for (let i = 1; i < timed.length; i++) {
      const seconds = (timed[i].at - timed[i - 1].at) / 1000;
      if (seconds <= LONGEST_GAP_SECONDS) gaps.set(timed[i].key, Fmt.clock(seconds));
    }
    return gaps;
  });

  protected readonly blocks = computed<Block[]>(() => {
    const editor = this.editor();
    const units = editor.units();
    const view = editor.view();
    const notes = editor.lastTimes();
    const gaps = this.gaps();
    const entries = this.entries();
    const log = editor.log();
    const blocks = entries.map((entry): Block => {
      const format = new SetFormat(loggableFromEntry(entry), units);
      const on = view?.exerciseId === entry.exerciseId ? view : null;
      const first = log ? entryStartIn(log, entry.exerciseId) : null;
      return {
        id: entry.exerciseId,
        name: entry.exerciseName,
        entry,
        time: first ? Fmt.time(first) : null,
        note: notes.get(entry.exerciseId) ?? null,
        rows: entry.sets.map((set, index) => ({
          index,
          number: index + 1,
          text: format.describeSet(set),
          gap: gaps.get(`${entry.exerciseId}|${index}`) ?? null,
          editing: on?.index === index,
        })),
        next: on !== null && on.index === null,
        open: on !== null,
      };
    });
    // An exercise picked joins the day with its first set.
    if (view && !entries.some((e) => e.exerciseId === view.exerciseId)) {
      blocks.push({
        id: view.exerciseId,
        name: view.exerciseName,
        entry: null,
        time: null,
        note: null,
        rows: [],
        next: true,
        open: true,
      });
    }
    return blocks;
  });

  /** Today, within the hour of the last set: how long since. Else nothing. */
  protected readonly nowText = computed(() => {
    const log = this.editor().log();
    const last = log ? lastSetAt(log) : null;
    const now = this.now();
    if (!last || !now || !this.editor().today()) return null;
    const seconds = (now.getTime() - last.getTime()) / 1000;
    return seconds >= 0 && seconds <= LONGEST_GAP_SECONDS
      ? `Resting · ${Fmt.clock(seconds)}`
      : null;
  });
}
