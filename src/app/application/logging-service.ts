import { IdGenerator } from '../domain/core/ids';
import { isActiveMembership } from '../domain/models/crate';
import { SharedExercise } from '../domain/models/crate-exercise';
import { LoggableExercise } from '../domain/exercises/loggable';
import {
  addEntry,
  addSet,
  bankActiveTime,
  elapsedSeconds,
  entryFor,
  entryOf,
  ExerciseLogEntry,
  isSubmitted,
  lastSetAt,
  pauseTimer,
  removeEntry,
  removeSet,
  replaceSet,
  resumeTimer,
  retimeEntry,
  SetLog,
  timed,
  totalSets,
  upsertEntry,
  withoutEmptyEntries,
  WorkoutLog,
  workoutLog,
} from '../domain/models/workout-log';
import { CrateRepository, WorkoutLogRepository } from '../domain/repositories';
import { implausibility } from '../domain/services/plausibility';
import { DomainError } from './errors';

/** The longest session a log can record. */
export const MAX_SESSION_SECONDS = 10 * 3600;

/** Most sets one exercise can hold. */
export const MAX_SETS = 30;
/** Most exercises one workout can hold. */
export const MAX_EXERCISES = 40;

/**
 * Recording what a Peach did: one session at a time, an exercise and a set
 * at a time, as it happens. Logs are the Peach's own: they are not tied to
 * a Crate or Matchup, and submitting one shares it, and the exercises in it,
 * with every Crate the Peach is active in, where it scores toward that
 * week's matchup. The Peach can keep editing it after that, set by set.
 */
export class LoggingService {
  constructor(
    private readonly deps: {
      logs: WorkoutLogRepository;
      crates: CrateRepository;
      ids: IdGenerator;
    },
  ) {}

  /** The Peach's newest unsubmitted log: the workout they have going, if any. */
  async currentLog(peachId: string): Promise<WorkoutLog | null> {
    return (await this.deps.logs.forPeach(peachId)).find((l) => !isSubmitted(l)) ?? null;
  }

  /**
   * Starts a workout, its clock running from `startedAt`. There is one at a
   * time: with one already going, that one is returned.
   */
  async startLog(peachId: string, startedAt: Date): Promise<WorkoutLog> {
    const going = await this.currentLog(peachId);
    if (going) return going;
    const log = workoutLog({
      id: this.deps.ids.newId(),
      peachId,
      startedAt,
      timerStartedAt: startedAt,
    });
    await this.deps.logs.save(log);
    return log;
  }

  /**
   * The Workout tab opened (or came back to the foreground): the workout
   * the Peach has going, its clock running again, or null with none.
   */
  async resumeDraft(peachId: string, now: Date): Promise<WorkoutLog | null> {
    const draft = await this.currentLog(peachId);
    if (!draft) return null;
    const opened = resumeTimer(draft, now);
    if (opened !== draft) await this.deps.logs.save(opened);
    return opened;
  }

  /**
   * Adds an exercise to a workout, with no sets yet (at the end, or at
   * `at`). One already there is left as it is.
   */
  async addExercise(
    logId: string,
    exercise: Omit<LoggableExercise, 'cues'>,
    at?: number,
  ): Promise<WorkoutLog> {
    return this.update(logId, (log) => {
      if (!entryFor(log, exercise.id) && log.entries.length >= MAX_EXERCISES) {
        throw new DomainError(`A workout holds up to ${MAX_EXERCISES} exercises.`);
      }
      return addEntry(log, entryOf(exercise, { sets: [] }), at);
    });
  }

  /**
   * Logs a set of an exercise in the workout, adding the exercise if it
   * isn't there yet (as of `startedAt`, else when the set was logged). A
   * set that says when it was logged (`set.at`) counts the time since the
   * last thing logged as time spent working out. With `at`, the set goes
   * there (putting one back).
   *
   * In a draft every set is timed (`now`), and the clock is the draft's.
   *
   * A workout begins with its first set: it then started as long ago as its
   * clock has run, so one set up on Sunday night and done on Monday counts
   * as Monday's.
   */
  async logSet(
    logId: string,
    exercise: Omit<LoggableExercise, 'cues'>,
    set: SetLog,
    now: Date,
    at?: number,
    startedAt?: Date,
  ): Promise<WorkoutLog> {
    return this.update(logId, (log) => {
      const entry = entryFor(log, exercise.id);
      if (!entry && log.entries.length >= MAX_EXERCISES) {
        throw new DomainError(`A workout holds up to ${MAX_EXERCISES} exercises.`);
      }
      if (entry && entry.sets.length >= MAX_SETS) {
        throw new DomainError(`An exercise holds up to ${MAX_SETS} sets.`);
      }
      if (isSubmitted(log)) {
        const holding = entry
          ? log
          : addEntry(log, entryOf(exercise, { sets: [], ...started(startedAt ?? set.at) }));
        return this.checked(
          // Not timed, or a set being put back where it was: no time was spent on it.
          addSet(
            set.at && at === undefined ? spent(log, holding, set.at) : holding,
            exercise.id,
            set,
            at,
          ),
          exercise.id,
        );
      }
      const holding = entry ? log : addEntry(log, entryOf(exercise, { sets: [] }));
      const running = resumeTimer(holding, now);
      const begun =
        totalSets(log) > 0
          ? running
          : {
              ...running,
              startedAt: new Date(now.getTime() - elapsedSeconds(running, now) * 1000),
            };
      return this.checked(addSet(begun, exercise.id, timed(set, set.at ?? now), at), exercise.id);
    });
  }

  /**
   * Logs the first set of a day: starts that day's log with it, shared at
   * once with the Peach's active Crates. `startedAt` is when the exercise
   * was begun, which places the log in its day and week.
   */
  async startDay(
    peachId: string,
    exercise: Omit<LoggableExercise, 'cues'>,
    set: SetLog,
    startedAt: Date,
    now: Date,
  ): Promise<WorkoutLog> {
    if (startedAt > now) throw new DomainError('A workout can’t start in the future.');
    const entry = entryOf(exercise, { sets: [set], at: startedAt });
    const problem = implausibility(entry);
    if (problem) throw new DomainError(problem);
    const begun = workoutLog({
      id: this.deps.ids.newId(),
      peachId,
      startedAt,
      entries: [{ ...entry, sets: [] }],
    });
    const log: WorkoutLog = {
      // Logged as it happens, the time since the exercise was begun was spent on it.
      ...(set.at ? bankActiveTime(begun, set.at) : begun),
      entries: [entry],
      status: 'submitted',
      completedAt: now,
      sharedWith: await this.activeCrateIds(peachId),
    };
    await this.deps.logs.saveSubmitted(log);
    return log;
  }

  /**
   * Corrects when an exercise was started. It stays on its day, and can't
   * be in the future; the exercises are kept in the order of their times.
   */
  async setExerciseTime(
    logId: string,
    exerciseId: string,
    at: Date,
    now: Date,
  ): Promise<WorkoutLog> {
    if (Number.isNaN(at.getTime()) || at > now) {
      throw new DomainError('An exercise can’t start in the future.');
    }
    return this.update(logId, (log) => {
      this.requireEntry(log, exerciseId);
      return retimeEntry(log, exerciseId, at);
    });
  }

  /**
   * Workouts used to be started and finished. Those a Peach left
   * unfinished are shared as they stand, empty ones dropped; a clock left
   * running stops at the last set logged. Returns how many were shared.
   */
  async settleDrafts(peachId: string, now: Date): Promise<number> {
    const drafts = (await this.deps.logs.forPeach(peachId)).filter((l) => !isSubmitted(l));
    let submitted = 0;
    for (const draft of drafts) {
      if (totalSets(draft) === 0) {
        await this.deps.logs.delete(draft);
        continue;
      }
      const running = draft.timerStartedAt;
      if (running) {
        const last = lastSetAt(draft);
        await this.deps.logs.save(pauseTimer(draft, last && last > running ? last : running));
      }
      await this.submit(draft.id, now);
      submitted++;
    }
    return submitted;
  }

  /** Changes the numbers of the set at `index` of an exercise. */
  async updateSet(
    logId: string,
    exerciseId: string,
    index: number,
    set: SetLog,
  ): Promise<WorkoutLog> {
    return this.update(logId, (log) => {
      if (!this.requireEntry(log, exerciseId).sets[index]) {
        throw new DomainError('That set isn’t there any more.');
      }
      return this.checked(replaceSet(log, exerciseId, index, set), exerciseId);
    });
  }

  /**
   * Takes the set at `index` out of an exercise. The exercise stays in a
   * workout under way; a finished one keeps at least one set.
   */
  async removeSet(logId: string, exerciseId: string, index: number): Promise<WorkoutLog> {
    return this.update(logId, (log) => {
      if (!this.requireEntry(log, exerciseId).sets[index]) {
        throw new DomainError('That set isn’t there any more.');
      }
      const updated = removeSet(log, exerciseId, index);
      if (!isSubmitted(log)) return updated;
      // Nothing left of an exercise: it goes too, but not the last one.
      const kept = withoutEmptyEntries(updated);
      if (kept.entries.length === 0) throw new DomainError('A workout needs at least one set.');
      return kept;
    });
  }

  /**
   * Adds or replaces the whole entry for one exercise, before or after
   * submitting (at `at` when it's new: putting one back where it was).
   */
  async recordEntry(logId: string, entry: ExerciseLogEntry, at?: number): Promise<WorkoutLog> {
    const problem = implausibility(entry);
    if (problem) throw new DomainError(problem);
    return this.update(logId, (log) =>
      entryFor(log, entry.exerciseId) ? upsertEntry(log, entry) : addEntry(log, entry, at),
    );
  }

  /** Removes an exercise and every set of it. */
  async removeEntry(logId: string, exerciseId: string): Promise<WorkoutLog> {
    return this.update(logId, (log) => {
      const updated = removeEntry(log, exerciseId);
      if (isSubmitted(log) && updated.entries.length === 0) {
        throw new DomainError('A workout needs at least one exercise.');
      }
      return updated;
    });
  }

  /**
   * Deletes one of the Peach's workouts, a draft or a finished one, with
   * its copies in their Crates: a week still open stops counting it, while
   * a closed week keeps its result. Returns it, to put back with `restore`.
   */
  async deleteLog(logId: string, peachId: string): Promise<WorkoutLog> {
    const log = await this.require(logId);
    if (log.peachId !== peachId) throw new DomainError('That isn’t your workout.');
    await this.deps.logs.delete(log);
    return log;
  }

  /**
   * Puts back a workout just deleted: a draft as it was, a finished one
   * shared again with those of its Crates the Peach is still in.
   */
  async restoreLog(log: WorkoutLog): Promise<WorkoutLog> {
    if (!isSubmitted(log)) {
      await this.deps.logs.save(log);
      return log;
    }
    const active = new Set(await this.activeCrateIds(log.peachId));
    const restored = { ...log, sharedWith: log.sharedWith.filter((id) => active.has(id)) };
    await this.deps.logs.saveSubmitted(restored);
    return restored;
  }

  /** Stops the clock while the log screen is closed; a no-op once submitted. */
  async pauseTimer(logId: string, now: Date): Promise<WorkoutLog> {
    const log = await this.require(logId);
    const paused = pauseTimer(log, now);
    if (paused !== log) await this.deps.logs.save(paused);
    return paused;
  }

  /**
   * Stops the clock and shares the log with the Peach's active Crates.
   * Points land in a matchup only if the log is submitted before that
   * week's round closes.
   */
  async submit(logId: string, now: Date): Promise<WorkoutLog> {
    const log = await this.require(logId);
    if (isSubmitted(log)) throw new DomainError('This workout has already been submitted.');
    // Exercises added but never done aren't part of what was done.
    const done = withoutEmptyEntries(log);
    if (done.entries.length === 0) throw new DomainError('Log at least one set first.');
    const submitted: WorkoutLog = {
      ...done,
      status: 'submitted',
      completedAt: now,
      durationSeconds: Math.min(MAX_SESSION_SECONDS, elapsedSeconds(log, now)),
      timerStartedAt: null,
      sharedWith: await this.activeCrateIds(log.peachId),
    };
    await this.deps.logs.saveSubmitted(submitted);
    return submitted;
  }

  /** Corrects when a submitted workout happened, how long it took, and its notes. */
  async editDetails(
    logId: string,
    details: { startedAt: Date; durationSeconds: number; notes: string },
    now: Date,
  ): Promise<WorkoutLog> {
    const { startedAt, durationSeconds } = details;
    if (Number.isNaN(startedAt.getTime()) || startedAt > now) {
      throw new DomainError('A workout can’t start in the future.');
    }
    if (!Number.isInteger(durationSeconds) || durationSeconds < 0) {
      throw new DomainError('Session time must be a whole number of seconds.');
    }
    if (durationSeconds > MAX_SESSION_SECONDS) {
      throw new DomainError('A session can’t be longer than 10 hours.');
    }
    return this.update(logId, (log) => {
      if (!isSubmitted(log)) throw new DomainError('Finish the workout first.');
      return { ...log, startedAt, durationSeconds, notes: details.notes.trim() || null };
    });
  }

  /**
   * Exercises crate-mates have logged in any of the Peach's Crates, for the
   * exercise picker; each is tagged with who logged it.
   */
  async crateExercises(peachId: string): Promise<SharedExercise[]> {
    const lists = await Promise.all(
      (await this.activeCrateIds(peachId)).map((id) => this.deps.logs.exercisesSharedWith(id)),
    );
    return lists.flat();
  }

  /**
   * Applies `change` and saves: a draft privately; a submitted log with its
   * copies, re-shared with the Crates it was shared with that the Peach is
   * still in.
   */
  private async update(
    logId: string,
    change: (log: WorkoutLog) => WorkoutLog,
  ): Promise<WorkoutLog> {
    const log = await this.require(logId);
    const changed = change(log);
    if (!isSubmitted(changed)) {
      await this.deps.logs.save(changed);
      return changed;
    }
    const active = new Set(await this.activeCrateIds(log.peachId));
    const updated = { ...changed, sharedWith: changed.sharedWith.filter((id) => active.has(id)) };
    await this.deps.logs.saveSubmitted(updated);
    return updated;
  }

  private requireEntry(log: WorkoutLog, exerciseId: string): ExerciseLogEntry {
    const entry = entryFor(log, exerciseId);
    if (!entry) throw new DomainError('That exercise isn’t in this workout.');
    return entry;
  }

  /** `log`, unless the numbers of `exerciseId` in it are ones nobody could do. */
  private checked(log: WorkoutLog, exerciseId: string): WorkoutLog {
    const entry = entryFor(log, exerciseId);
    const problem = entry ? implausibility(entry) : null;
    if (problem) throw new DomainError(problem);
    return log;
  }

  private async require(logId: string): Promise<WorkoutLog> {
    const log = await this.deps.logs.getById(logId);
    if (!log) throw new DomainError('Workout log not found.');
    return log;
  }

  private async activeCrateIds(peachId: string): Promise<string[]> {
    return (await this.deps.crates.membershipsFor(peachId))
      .filter(isActiveMembership)
      .map((m) => m.crateId)
      .sort();
  }
}

/** The `at` of a new entry, as a property only when there is one. */
function started(at: Date | undefined): { at?: Date } {
  return at ? { at } : {};
}

/**
 * `holding` (the log, with the exercise a set is going to) with the time
 * up to that set counted: from the last thing logged before it, or, after
 * a break, from when its exercise was added.
 */
function spent(log: WorkoutLog, holding: WorkoutLog, at: Date): WorkoutLog {
  const carried = bankActiveTime(log, at);
  return carried === log
    ? bankActiveTime(holding, at)
    : { ...holding, durationSeconds: carried.durationSeconds };
}
