import { computed, inject, linkedSignal, signal, Signal, untracked } from '@angular/core';
import { MatBottomSheet } from '@angular/material/bottom-sheet';
import { MatDialog } from '@angular/material/dialog';

import { LocalDate, localDateOfLocal } from '../../../domain/core/local-date';
import { LoggableExercise } from '../../../domain/exercises/loggable';
import {
  entryFor,
  entryStartIn,
  ExerciseLogEntry,
  lastActivityAt,
  loggableFromEntry,
  LONGEST_GAP_SECONDS,
  timed,
  totalSets,
  WorkoutLog,
} from '../../../domain/models/workout-log';
import { lastEntry } from '../../../domain/services/last-entry';
import { AppState } from '../../../state/app-state';
import { Fmt } from '../../format';
import { EntryTimeData, EntryTimeDialog } from './entry-time-dialog';
import { crateExercisesFor, openExercisePicker, recentEntries } from './exercise-picker-sheet';
import { DialSpec, SetDraft, SetFormat } from './set-format';

/** The one set open on the timeline, and what its editor shows. */
export interface EditorView {
  readonly exerciseId: string;
  readonly exerciseName: string;
  /** The set being changed; null for the exercise's next set. */
  readonly index: number | null;
  /** The set's number, from 1. */
  readonly number: number;
  /** "Last time: 8 × 60 kg", when there was one. */
  readonly hint: string | null;
  readonly dials: readonly DialSpec[];
  /** What reads between two dials: "×", ":", "in". */
  readonly joiner: string | null;
  /** Whether the numbers make a set. */
  readonly valid: boolean;
}

/** A set to act on, as the timeline names it. */
export interface SetRef {
  readonly entry: ExerciseLogEntry;
  readonly index: number;
}

/**
 * Logging a day a set at a time, on its timeline: which set is open, the
 * numbers on its dials, and every change the timeline can make. There is
 * nothing to start or finish: the first set logged on a day makes its
 * log, every change saves and is shared at once, and removals offer Undo.
 *
 * One set is open at a time: the next set of an exercise just added or
 * picked on the timeline, or a logged set being changed. Today, while
 * you're at it (something was logged in the last hour), the next set of
 * the exercise you're on opens without asking.
 *
 * Sets logged today are timed, and so count toward time spent working
 * out; ones added to another day aren't. An exercise is timed from when
 * it's added.
 *
 * Make it in an injection context (a field initializer), with the log
 * and, where a day may have no log yet, the day.
 */
export class LogEditor {
  private readonly state = inject(AppState);
  private readonly sheet = inject(MatBottomSheet);
  private readonly dialog = inject(MatDialog);
  private readonly myLogs = this.state.myLogs.value;

  /** Exercises crate-mates have logged, with who logged them, for the picker. */
  private readonly fromCrates = this.state.query(
    () => this.state.peachId() ?? undefined,
    (me, app) => crateExercisesFor(app, me),
  );

  constructor(
    /** The log being added to and changed; null for a day with nothing on it yet. */
    readonly log: Signal<WorkoutLog | null>,
    /** The day being logged. Without it, the day is the log's own. */
    private readonly forDay?: Signal<LocalDate>,
  ) {}

  readonly units = this.state.units;

  /** The day sets are logged on, or null with neither a day nor a log. */
  readonly day = computed<LocalDate | null>(() => {
    const log = this.log();
    return this.forDay?.() ?? (log ? localDateOfLocal(log.startedAt) : null);
  });
  /** Logging as it happens: sets are timed, and the rest since the last one counts. */
  readonly today = computed(() => this.day() === this.state.today());

  /** What's open belongs to this day (or, without one, this log). */
  private readonly scope = computed(() => this.forDay?.() ?? this.log()?.id ?? null);

  /** The exercise new sets go to, once one is picked, and when that was. */
  private readonly aimed = linkedSignal<unknown, { exercise: LoggableExercise; at: Date } | null>({
    source: this.scope,
    computation: () => null,
  });
  /** The set being changed, open until it's saved or left. */
  private readonly changing = linkedSignal<
    unknown,
    { exercise: LoggableExercise; index: number } | null
  >({ source: this.scope, computation: () => null });
  /** The next set was put away: it stays closed until one is asked for. */
  private readonly putAway = linkedSignal<unknown, boolean>({
    source: this.scope,
    computation: () => false,
  });

  /** A change is being saved. */
  readonly busy = signal(false);

  /** The exercise and set that's open, or null when none is. */
  private readonly on = computed<{ exercise: LoggableExercise; index: number | null } | null>(
    () => {
      if (!this.day()) return null;
      const log = this.log();
      const changing = this.changing();
      if (log && changing && entryFor(log, changing.exercise.id)?.sets[changing.index]) {
        return changing;
      }
      const aimed = this.aimed();
      // An exercise can be picked before its first set is in, and its log before that.
      if (aimed) return { exercise: aimed.exercise, index: null };
      // Mid-workout, the next set of the exercise you're on is open without asking.
      const last = log && !this.putAway() && this.atIt(log) ? log.entries.at(-1) : undefined;
      return last ? { exercise: this.loggable(last), index: null } : null;
    },
  );

  /** Changes with the set that's open, and when a set of its exercise comes or goes. */
  readonly setKey = computed(() => {
    const log = this.log();
    const on = this.on();
    if (!on) return null;
    const sets = (log && entryFor(log, on.exercise.id)?.sets.length) ?? 0;
    return `${this.scope()}|${on.exercise.id}|${on.index ?? 'new'}|${sets}`;
  });

  /** How the open set's exercise is logged. */
  private readonly format = computed(() => {
    const on = this.on();
    return on && new SetFormat(on.exercise, this.state.units());
  });

  /**
   * The numbers on the dials. They start from the set being changed;
   * for a new set, from the one before it, else from last time's first.
   * They're kept while the workout changes around them.
   */
  private readonly draft = linkedSignal<string | null, SetDraft | null>({
    source: this.setKey,
    computation: () => untracked(() => this.startingDraft()),
  });

  /** The set open on the timeline, or null. */
  readonly view = computed<EditorView | null>(() => {
    const log = this.log();
    const on = this.on();
    const format = this.format();
    const draft = this.draft();
    if (!on || !format || !draft) return null;
    const done = (log && entryFor(log, on.exercise.id)?.sets.length) ?? 0;
    const number = (on.index ?? done) + 1;
    const before = this.lastTime(on.exercise.id);
    const then = before?.sets[Math.min(number, before.sets.length) - 1];
    return {
      exerciseId: on.exercise.id,
      exerciseName: on.exercise.name,
      index: on.index,
      number,
      hint: then ? `Last time: ${format.describeSet(then)}` : null,
      dials: format.dials(draft, then ? format.draft(then) : null),
      joiner: format.joiner,
      valid: format.toSet(draft) !== null,
    };
  });

  /** "Last time: 3 sets · 24 reps · 60 kg", for each exercise in the workout done before. */
  readonly lastTimes = computed<ReadonlyMap<string, string>>(() => {
    const units = this.state.units();
    const notes = new Map<string, string>();
    for (const e of this.log()?.entries ?? []) {
      const before = this.lastTime(e.exerciseId);
      if (before) notes.set(e.exerciseId, `Last time: ${Fmt.entrySummary(before, units)}`);
    }
    return notes;
  });

  /** A dial of the open set was turned to `value`. */
  turn(dial: DialSpec, value: number): void {
    this.draft.update((d) => d && { ...d, ...dial.patch(value, d) });
  }

  /** Opens the exercise picker; resolves with the pick, if any. */
  pick(title?: string): Promise<LoggableExercise | undefined> {
    const log = this.log();
    return openExercisePicker(this.sheet, {
      catalog: this.state.catalog,
      recent: recentEntries(this.myLogs() ?? [], log?.id ?? null),
      fromCrates: this.fromCrates.value() ?? [],
      loggedIds: new Set(log?.entries.map((e) => e.exerciseId) ?? []),
      units: this.state.units(),
      newId: () => this.state.app.ids.newId(),
      title,
    });
  }

  /** Picks an exercise and opens its next set; it joins the day with its first set. */
  async addExercise(): Promise<void> {
    const exercise = await this.pick();
    if (exercise) this.aim(exercise);
  }

  /** Opens the next set of an exercise. */
  aim(exercise: LoggableExercise | ExerciseLogEntry): void {
    this.changing.set(null);
    this.putAway.set(false);
    this.aimed.set({
      exercise: 'exerciseId' in exercise ? this.loggable(exercise) : exercise,
      at: this.clock(),
    });
  }

  /** Opens a set already logged, to change it. */
  edit({ entry, index }: SetRef): void {
    this.changing.set({ exercise: this.loggable(entry), index });
  }

  /** Leaves the set being changed as it is; with none, closes the new one. */
  close(): void {
    if (this.changing()) return this.changing.set(null);
    this.aimed.set(null);
    this.putAway.set(true);
  }

  /** Logs the open set, or saves the one being changed. */
  async commit(): Promise<void> {
    const log = this.log();
    const on = this.on();
    const draft = this.draft();
    const me = this.state.peachId();
    if (!on || !draft || !me || this.busy()) return;
    const set = this.format()?.toSet(draft);
    if (!set) return;
    const { exercise, index } = on;
    this.busy.set(true);
    try {
      if (index !== null) {
        if (!log) return;
        const saved = await this.state.run((app) =>
          app.loggingService.updateSet(log.id, exercise.id, index, set),
        );
        if (saved) this.changing.set(null);
        return;
      }
      const now = this.state.now();
      // Today it's logged as it happens. On another day there's no saying when.
      const done = this.today() ? timed(set, now) : set;
      // A new exercise is timed from when it was added.
      const aimed = this.aimed();
      const started = aimed?.exercise.id === exercise.id ? aimed.at : this.clock();
      const logged = await this.state.run((app) =>
        log
          ? app.loggingService.logSet(log.id, exercise, done, now, undefined, started)
          : app.loggingService.startDay(me, exercise, done, started, now),
      );
      if (logged) buzz();
    } finally {
      this.busy.set(false);
    }
  }

  /** Corrects when an exercise was started, on a dialog. */
  async retime(entry: ExerciseLogEntry): Promise<void> {
    const log = this.log();
    const day = this.day();
    if (!log || !day) return;
    const was = entryStartIn(log, entry.exerciseId);
    const ref = this.dialog.open<EntryTimeDialog, EntryTimeData, Date>(EntryTimeDialog, {
      data: { exerciseName: entry.exerciseName, day, at: was },
      width: '320px',
    });
    const at = await new Promise<Date | undefined>((resolve) =>
      ref.afterClosed().subscribe(resolve),
    );
    if (!at || at.getTime() === was?.getTime()) return;
    await this.state.run((app) =>
      app.loggingService.setExerciseTime(log.id, entry.exerciseId, at, this.state.now()),
    );
  }

  /** Removes the set being changed. */
  async removeEditing(): Promise<void> {
    const log = this.log();
    const changing = this.changing();
    const entry = log && changing ? entryFor(log, changing.exercise.id) : undefined;
    if (entry && changing) await this.removeSet({ entry, index: changing.index });
  }

  /** Removes a set at once, with Undo to put it back where it was. */
  async removeSet({ entry, index }: SetRef): Promise<void> {
    const log = this.log();
    const set = entry.sets[index];
    if (!log || !set) return;
    const said = `Removed set ${index + 1} of ${entry.exerciseName}.`;
    // The day's only set: the log goes with it.
    if (totalSets(log) === 1) return this.removeLog(log, said);
    const position = log.entries.findIndex((e) => e.exerciseId === entry.exerciseId);
    const removed = await this.state.run((app) =>
      app.loggingService.removeSet(log.id, entry.exerciseId, index),
    );
    if (!removed) return;
    if (this.changing()?.exercise.id === entry.exerciseId) this.changing.set(null);
    this.state.toast(said, () => {
      const now = this.log();
      void this.state.run((app) =>
        // An exercise goes with its last set.
        now && entryFor(now, entry.exerciseId)
          ? app.loggingService.logSet(log.id, this.loggable(entry), set, this.state.now(), index)
          : app.loggingService.recordEntry(log.id, { ...entry, sets: [set] }, position),
      );
    });
  }

  /** Removes an exercise and its sets at once, with Undo. */
  async removeExercise(entry: ExerciseLogEntry): Promise<void> {
    const log = this.log();
    if (!log) return;
    const said = `Removed ${entry.exerciseName}.`;
    // The day's only exercise: the log goes with it.
    if (log.entries.length === 1) return this.removeLog(log, said);
    const position = log.entries.findIndex((e) => e.exerciseId === entry.exerciseId);
    const removed = await this.state.run((app) =>
      app.loggingService.removeEntry(log.id, entry.exerciseId),
    );
    if (!removed) return;
    this.forget(entry.exerciseId);
    this.state.toast(said, () => {
      void this.state.run((app) => app.loggingService.recordEntry(log.id, entry, position));
    });
  }

  /** Removes the last of what a day's log holds, and so the log; Undo puts it back. */
  private async removeLog(log: WorkoutLog, said: string): Promise<void> {
    const removed = await this.state.run((app) =>
      app.loggingService.deleteLog(log.id, log.peachId),
    );
    if (!removed) return;
    for (const e of log.entries) this.forget(e.exerciseId);
    this.state.toast(said, () => {
      void this.state.run((app) => app.loggingService.restoreLog(removed));
    });
  }

  /** Nothing stays open on an exercise that's gone. */
  private forget(exerciseId: string): void {
    if (this.aimed()?.exercise.id === exerciseId) this.aimed.set(null);
    if (this.changing()?.exercise.id === exerciseId) this.changing.set(null);
  }

  /** Whether something was logged today within the hour: a workout is going on. */
  private atIt(log: WorkoutLog): boolean {
    if (!this.today()) return false;
    const last = lastActivityAt(log);
    const since = last ? untracked(() => this.state.now()).getTime() - last.getTime() : null;
    return since !== null && since >= 0 && since <= LONGEST_GAP_SECONDS * 1000;
  }

  /**
   * The time to put on something added now: now, today; on another day,
   * that day at this time of day.
   */
  private clock(): Date {
    const now = this.state.now();
    const day = this.day();
    if (!day || this.today()) return now;
    const pad = (n: number) => String(n).padStart(2, '0');
    return new Date(`${day}T${pad(now.getHours())}:${pad(now.getMinutes())}`);
  }

  private startingDraft(): SetDraft | null {
    const log = this.log();
    const on = this.on();
    const format = this.format();
    if (!on || !format) return null;
    const sets = (log && entryFor(log, on.exercise.id)?.sets) ?? [];
    if (on.index !== null) return format.draft(sets[on.index] ?? null);
    return format.draft(sets.at(-1) ?? this.lastTime(on.exercise.id)?.sets[0] ?? null);
  }

  /** The last time this exercise was done, in another workout. */
  private lastTime(exerciseId: string): ExerciseLogEntry | null {
    const before = lastEntry(this.myLogs() ?? [], exerciseId, this.log()?.id);
    return before && before.sets.length > 0 ? before : null;
  }

  private loggable(entry: ExerciseLogEntry): LoggableExercise {
    return loggableFromEntry(entry, this.state.catalog.byId(entry.exerciseId)?.cues ?? null);
  }
}

/** A short buzz, where the device has one: the set is in. */
function buzz(): void {
  try {
    navigator.vibrate?.(20);
  } catch {
    // Not supported, or not allowed yet.
  }
}
