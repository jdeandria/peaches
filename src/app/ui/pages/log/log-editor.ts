import { computed, inject, linkedSignal, signal, Signal, untracked } from '@angular/core';
import { MatBottomSheet } from '@angular/material/bottom-sheet';

import { LoggableExercise } from '../../../domain/exercises/loggable';
import {
  entryFor,
  ExerciseLogEntry,
  isSubmitted,
  loggableFromEntry,
  WorkoutLog,
} from '../../../domain/models/workout-log';
import { lastEntry } from '../../../domain/services/last-entry';
import { AppState } from '../../../state/app-state';
import { Fmt } from '../../format';
import { crateExercisesFor, openExercisePicker, recentEntries } from './exercise-picker-sheet';
import { SetDraft, SetFormat, StepperSpec } from './set-format';

/** The set the composer is on: a new one of an exercise, or one being changed. */
export interface EditorTarget {
  readonly exerciseId: string;
  /** The set being changed; null for the exercise's next set. */
  readonly index: number | null;
}

/** What the set composer shows. */
export interface ComposerView {
  readonly exerciseName: string;
  /** The set's number, from 1. */
  readonly number: number;
  /** Changing a set already logged, rather than logging the next. */
  readonly editing: boolean;
  /** "Last time: 8 × 60 kg", when there was one. */
  readonly hint: string | null;
  readonly steppers: readonly StepperSpec[];
  /** Whether the numbers make a set. */
  readonly valid: boolean;
}

/** A set to act on, as the timeline names it. */
export interface SetRef {
  readonly entry: ExerciseLogEntry;
  readonly index: number;
}

/**
 * Editing one workout a set at a time: which set the composer is on, the
 * numbers in it, and every change the timeline and composer can make. The
 * Workout tab (a workout under way) and a finished workout's page share it.
 *
 * In a workout under way the composer is always there, on the next set of
 * the exercise last added (or one picked on the timeline). On a finished
 * workout it comes up only to change a set or add one.
 *
 * Every change saves at once; removals offer Undo. Make it in an injection
 * context (a field initializer).
 */
export class LogEditor {
  private readonly state = inject(AppState);
  private readonly sheet = inject(MatBottomSheet);
  private readonly myLogs = this.state.myLogs.value;

  /** Exercises crate-mates have logged, with who logged them, for the picker. */
  private readonly fromCrates = this.state.query(
    () => this.state.peachId() ?? undefined,
    (me, app) => crateExercisesFor(app, me),
  );

  /** The exercise new sets go to, once one is picked. */
  private readonly aimed = signal<LoggableExercise | null>(null);
  /** The set being changed, which the composer shows until it's saved or left. */
  private readonly changing = signal<{ exercise: LoggableExercise; index: number } | null>(null);

  /** A change is being saved. */
  readonly busy = signal(false);

  constructor(private readonly log: Signal<WorkoutLog | null>) {}

  private readonly live = computed(() => {
    const log = this.log();
    return log !== null && !isSubmitted(log);
  });

  /** The exercise and set the composer is on, or null when it's away. */
  private readonly on = computed<{ exercise: LoggableExercise; index: number | null } | null>(
    () => {
      const log = this.log();
      if (!log) return null;
      const changing = this.changing();
      if (changing && entryFor(log, changing.exercise.id)?.sets[changing.index]) return changing;
      const aimed = this.aimed();
      // On a finished workout an exercise can be picked before its first set is in.
      if (aimed && (entryFor(log, aimed.id) || !this.live())) {
        return { exercise: aimed, index: null };
      }
      const last = this.live() ? log.entries.at(-1) : undefined;
      return last ? { exercise: this.loggable(last), index: null } : null;
    },
  );

  readonly target = computed<EditorTarget | null>(() => {
    const on = this.on();
    return on && { exerciseId: on.exercise.id, index: on.index };
  });

  /** Changes with the set the composer is on, and when a set of its exercise comes or goes. */
  private readonly setKey = computed(() => {
    const log = this.log();
    const on = this.on();
    if (!log || !on) return null;
    const sets = entryFor(log, on.exercise.id)?.sets.length ?? 0;
    return `${log.id}|${on.exercise.id}|${on.index ?? 'new'}|${sets}`;
  });

  /**
   * The numbers in the composer. They start from the set being changed;
   * for a new set, from the one before it, else from last time's first.
   * They're kept while the workout changes around them.
   */
  private readonly draft = linkedSignal<string | null, SetDraft | null>({
    source: this.setKey,
    computation: () => untracked(() => this.startingDraft()),
  });

  readonly composer = computed<ComposerView | null>(() => {
    const log = this.log();
    const on = this.on();
    const draft = this.draft();
    if (!log || !on || !draft) return null;
    const format = this.format(on.exercise);
    const done = entryFor(log, on.exercise.id)?.sets.length ?? 0;
    const number = (on.index ?? done) + 1;
    const before = this.lastTime(on.exercise.id);
    const then = before?.sets[Math.min(number, before.sets.length) - 1];
    return {
      exerciseName: on.exercise.name,
      number,
      editing: on.index !== null,
      hint: then ? `Last time: ${format.describeSet(then)}` : null,
      steppers: format.steppers(draft),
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

  /** Sets one of the composer's numbers. */
  set(key: keyof SetDraft, value: number): void {
    this.draft.update((d) => d && { ...d, [key]: value });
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

  /**
   * Picks an exercise and puts the composer on its next set. In a workout
   * under way it joins the timeline at once; a finished one takes it with
   * its first set.
   */
  async addExercise(): Promise<void> {
    const log = this.log();
    if (!log) return;
    const exercise = await this.pick();
    if (!exercise) return;
    if (!isSubmitted(log) && !entryFor(log, exercise.id)) {
      const added = await this.state.run((app) => app.loggingService.addExercise(log.id, exercise));
      if (!added) return;
    }
    this.aim(exercise);
  }

  /** Puts the composer on the next set of an exercise. */
  aim(exercise: LoggableExercise | ExerciseLogEntry): void {
    this.changing.set(null);
    this.aimed.set('exerciseId' in exercise ? this.loggable(exercise) : exercise);
  }

  /** Puts the composer on a set already logged, to change it. */
  edit({ entry, index }: SetRef): void {
    this.changing.set({ exercise: this.loggable(entry), index });
  }

  /** Leaves the set being changed as it is; with none, puts the composer away. */
  close(): void {
    if (this.changing()) this.changing.set(null);
    else this.aimed.set(null);
  }

  /** Logs the composer's set, or saves the one being changed. */
  async commit(): Promise<void> {
    const log = this.log();
    const on = this.on();
    const draft = this.draft();
    if (!log || !on || !draft || this.busy()) return;
    const set = this.format(on.exercise).toSet(draft);
    if (!set) return;
    const { exercise, index } = on;
    this.busy.set(true);
    try {
      if (index !== null) {
        const saved = await this.state.run((app) =>
          app.loggingService.updateSet(log.id, exercise.id, index, set),
        );
        if (saved) this.changing.set(null);
        return;
      }
      const logged = await this.state.run((app) =>
        app.loggingService.logSet(log.id, exercise, set, this.state.now()),
      );
      if (logged) buzz();
    } finally {
      this.busy.set(false);
    }
  }

  /** Removes the set the composer is changing. */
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
    const position = log.entries.findIndex((e) => e.exerciseId === entry.exerciseId);
    const removed = await this.state.run((app) =>
      app.loggingService.removeSet(log.id, entry.exerciseId, index),
    );
    if (!removed) return;
    if (this.changing()?.exercise.id === entry.exerciseId) this.changing.set(null);
    this.state.toast(`Removed set ${index + 1} of ${entry.exerciseName}.`, () => {
      const now = this.log();
      void this.state.run((app) =>
        // A finished workout drops an exercise with its last set.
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
    const position = log.entries.findIndex((e) => e.exerciseId === entry.exerciseId);
    const removed = await this.state.run((app) =>
      app.loggingService.removeEntry(log.id, entry.exerciseId),
    );
    if (!removed) return;
    if (this.aimed()?.id === entry.exerciseId) this.aimed.set(null);
    if (this.changing()?.exercise.id === entry.exerciseId) this.changing.set(null);
    this.state.toast(`Removed ${entry.exerciseName}.`, () => {
      void this.state.run((app) => app.loggingService.recordEntry(log.id, entry, position));
    });
  }

  private startingDraft(): SetDraft | null {
    const log = this.log();
    const on = this.on();
    if (!log || !on) return null;
    const format = this.format(on.exercise);
    const sets = entryFor(log, on.exercise.id)?.sets ?? [];
    if (on.index !== null) return format.draft(sets[on.index] ?? null);
    return format.draft(sets.at(-1) ?? this.lastTime(on.exercise.id)?.sets[0] ?? null);
  }

  /** The last time this exercise was done, in another workout. */
  private lastTime(exerciseId: string): ExerciseLogEntry | null {
    const before = lastEntry(this.myLogs() ?? [], exerciseId, this.log()?.id);
    return before && before.sets.length > 0 ? before : null;
  }

  private format(exercise: LoggableExercise): SetFormat {
    return new SetFormat(exercise, this.state.units());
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
