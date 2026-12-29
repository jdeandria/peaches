import {
  dateTimeFromJson,
  dateTimeOrNullFromJson,
  dateTimeToJson,
  enumFromJson,
  intFromJson,
  intOrNullFromJson,
  JsonMap,
  mapListFromJson,
  numberOrNullFromJson,
  requireString,
  stringListFromJson,
  stringOrNull,
} from '../core/json';
import { LOG_TRACKS, LoggableExercise, LogTrack } from '../exercises/loggable';
import { DISTANCE_KINDS, DistanceKind } from './scoring';

/** What was actually done in one set. */
export interface SetLog {
  readonly reps: number | null;
  readonly loadKg: number | null;
  readonly seconds: number | null;
  readonly meters: number | null;
  /**
   * When it was logged, for a set logged as it happened: the session's
   * timeline shows it, and the rest since. Absent on sets added afterwards
   * (and on everything logged before sets were timed).
   */
  readonly at?: Date;
}

/** Builds a set, checking it records reps, seconds or metres. */
export function setLog(init: Partial<SetLog>): SetLog {
  const s: SetLog = { reps: null, loadKg: null, seconds: null, meters: null, ...init };
  if (s.reps === null && s.seconds === null && s.meters === null) {
    throw new RangeError('A set must record reps, seconds or meters');
  }
  return s;
}

/**
 * Everything logged against one exercise in a session.
 *
 * How the exercise is logged (its name, track, whether it takes a load and
 * its distance kind) is copied in, so an entry renders, scores and can be
 * logged again on its own: custom exercises exist only in the entries of
 * the Peach who made them up, and in the Crates those entries are shared
 * with.
 */
export interface ExerciseLogEntry {
  readonly exerciseId: string;
  readonly exerciseName: string;
  readonly track: LogTrack;
  readonly takesLoad: boolean;
  /** Which distance category metres count toward; null when distance doesn't score. */
  readonly distanceKind: DistanceKind | null;
  readonly sets: readonly SetLog[];
  readonly rpe: number | null;
  readonly notes: string | null;
  /**
   * When the exercise was added to the day: its time on the timeline,
   * which the Peach can correct. Absent on entries logged before exercises
   * were timed; those go by their first timed set.
   */
  readonly at?: Date;
}

export type NewExerciseLogEntry = Pick<ExerciseLogEntry, 'exerciseId' | 'sets'> &
  Partial<ExerciseLogEntry>;

/** Builds an entry; how it is logged defaults to what its sets record. */
export function exerciseLogEntry(init: NewExerciseLogEntry): ExerciseLogEntry {
  const e: ExerciseLogEntry = {
    exerciseName: init.exerciseId,
    track: trackOfSets(init.sets),
    takesLoad: init.sets.some((s) => s.loadKg !== null),
    distanceKind: null,
    rpe: null,
    notes: null,
    ...init,
  };
  if (e.rpe !== null && (e.rpe < 1 || e.rpe > 10)) throw new RangeError('rpe is 1..10');
  return e;
}

/** An entry for `exercise`, copying in how it is logged. */
export function entryOf(
  exercise: Omit<LoggableExercise, 'cues'>,
  init: Pick<ExerciseLogEntry, 'sets'> & Partial<ExerciseLogEntry>,
): ExerciseLogEntry {
  return exerciseLogEntry({
    exerciseId: exercise.id,
    exerciseName: exercise.name,
    track: exercise.track,
    takesLoad: exercise.takesLoad,
    distanceKind: exercise.distanceKind,
    ...init,
  });
}

function trackOfSets(sets: readonly SetLog[]): LogTrack {
  if (sets.some((s) => s.meters !== null)) return 'distance';
  return sets.some((s) => s.reps !== null) ? 'reps' : 'time';
}

/** The exercise an entry was logged against, to log it again. */
export function loggableFromEntry(
  e: ExerciseLogEntry,
  cues: string | null = null,
): LoggableExercise {
  return {
    id: e.exerciseId,
    name: e.exerciseName,
    track: e.track,
    takesLoad: e.takesLoad,
    distanceKind: e.distanceKind,
    cues,
  };
}

export function totalReps(e: ExerciseLogEntry): number {
  return e.sets.reduce((sum, s) => sum + (s.reps ?? 0), 0);
}

export function totalSeconds(e: ExerciseLogEntry): number {
  return e.sets.reduce((sum, s) => sum + (s.seconds ?? 0), 0);
}

export function totalMeters(e: ExerciseLogEntry): number {
  return e.sets.reduce((sum, s) => sum + (s.meters ?? 0), 0);
}

/** Volume load in kg (reps x load), useful for progress tracking. */
export function volumeLoadKg(e: ExerciseLogEntry): number {
  return e.sets.reduce((sum, s) => sum + (s.reps ?? 0) * (s.loadKg ?? 0), 0);
}

export const WORKOUT_LOG_STATUSES = ['inProgress', 'submitted'] as const;
export type WorkoutLogStatus = (typeof WORKOUT_LOG_STATUSES)[number];

/**
 * A Peach's record of a training session, owned by the Peach.
 *
 * Logs belong to no Crate or Matchup. When submitted, a log is shared with
 * every Crate the Peach is active in (`sharedWith`); a Matchup scores the
 * shared logs its two Peaches started inside its week, so one workout counts
 * in every Crate, each with that Crate's own rules. The Peach can still edit
 * a submitted log, and the shared copies follow.
 *
 * A Peach logs a day at a time, and a day's log is shared from its first
 * set: there is nothing to start or finish. `durationSeconds` is the time
 * spent working out, which adds up as sets are logged (`bankActiveTime`)
 * and can be corrected.
 *
 * Logs made before that (and by bots, and in tests) went through a draft
 * first: `inProgress`, private, with a clock that ran while the log was
 * open (`timerStartedAt`), then submitted. A draft may hold an exercise
 * with no sets yet; those are dropped on submit.
 */
export interface WorkoutLog {
  readonly id: string;
  readonly peachId: string;
  /** When the session began; decides which week the log counts toward. */
  readonly startedAt: Date;
  readonly completedAt: Date | null;
  readonly status: WorkoutLogStatus;
  readonly entries: readonly ExerciseLogEntry[];
  /** Time on the clock, not counting a segment that is still running. */
  readonly durationSeconds: number;
  /** When the running segment started; null while paused and once submitted. */
  readonly timerStartedAt: Date | null;
  readonly notes: string | null;
  /** Crates the log is shared with. */
  readonly sharedWith: readonly string[];
}

export type NewWorkoutLog = Pick<WorkoutLog, 'id' | 'peachId' | 'startedAt'> & Partial<WorkoutLog>;

export function workoutLog(init: NewWorkoutLog): WorkoutLog {
  return {
    completedAt: null,
    status: 'inProgress',
    entries: [],
    durationSeconds: 0,
    timerStartedAt: null,
    notes: null,
    sharedWith: [],
    ...init,
  };
}

export function isSubmitted(log: WorkoutLog): boolean {
  return log.status === 'submitted';
}

/** Seconds on the clock at `now`, including a running segment. */
export function elapsedSeconds(log: WorkoutLog, now: Date): number {
  const running = log.timerStartedAt
    ? Math.max(0, Math.floor((now.getTime() - log.timerStartedAt.getTime()) / 1000))
    : 0;
  return log.durationSeconds + running;
}

/** Banks the running segment and stops the clock. */
export function pauseTimer(log: WorkoutLog, now: Date): WorkoutLog {
  if (!log.timerStartedAt) return log;
  return { ...log, durationSeconds: elapsedSeconds(log, now), timerStartedAt: null };
}

/** Starts the clock again. */
export function resumeTimer(log: WorkoutLog, now: Date): WorkoutLog {
  return log.timerStartedAt ? log : { ...log, timerStartedAt: now };
}

/** Whether the workout has started: its clock has run, or is running. */
export function hasStarted(log: WorkoutLog): boolean {
  return log.timerStartedAt !== null || log.durationSeconds > 0;
}

/**
 * Starts the workout at `now`, which then decides the week it counts
 * toward; once started, only resumes the clock.
 */
export function startSession(log: WorkoutLog, now: Date): WorkoutLog {
  if (hasStarted(log)) return resumeTimer(log, now);
  return { ...log, startedAt: now, timerStartedAt: now };
}

export function entryFor(log: WorkoutLog, exerciseId: string): ExerciseLogEntry | undefined {
  return log.entries.find((e) => e.exerciseId === exerciseId);
}

/** Returns a copy with `entry` replacing any existing entry for the same exercise. */
export function upsertEntry(log: WorkoutLog, entry: ExerciseLogEntry): WorkoutLog {
  const i = log.entries.findIndex((e) => e.exerciseId === entry.exerciseId);
  const entries = [...log.entries];
  if (i < 0) entries.push(entry);
  else entries[i] = entry;
  return { ...log, entries };
}

/** Returns a copy without the entry for `exerciseId`. */
export function removeEntry(log: WorkoutLog, exerciseId: string): WorkoutLog {
  return { ...log, entries: log.entries.filter((e) => e.exerciseId !== exerciseId) };
}

export function totalSets(log: WorkoutLog): number {
  return log.entries.reduce((n, e) => n + e.sets.length, 0);
}

// ── Sets, one at a time ───────────────────────────────────────────────────

/**
 * Adds an exercise (at the end, or at `at`: putting one back where it
 * was). An exercise already in the log stays as it is.
 */
export function addEntry(log: WorkoutLog, entry: ExerciseLogEntry, at?: number): WorkoutLog {
  if (entryFor(log, entry.exerciseId)) return log;
  const entries = [...log.entries];
  entries.splice(Math.max(0, Math.min(at ?? entries.length, entries.length)), 0, entry);
  return { ...log, entries };
}

/** Changes one exercise's sets; a log without that exercise is returned as it is. */
function withSets(
  log: WorkoutLog,
  exerciseId: string,
  change: (sets: readonly SetLog[]) => readonly SetLog[],
): WorkoutLog {
  const entry = entryFor(log, exerciseId);
  if (!entry) return log;
  const sets = change(entry.sets);
  return sets === entry.sets ? log : upsertEntry(log, { ...entry, sets });
}

/** Adds a set to an exercise: after its last, or at `at` (putting one back where it was). */
export function addSet(log: WorkoutLog, exerciseId: string, set: SetLog, at?: number): WorkoutLog {
  return withSets(log, exerciseId, (sets) => {
    const next = [...sets];
    next.splice(Math.max(0, Math.min(at ?? next.length, next.length)), 0, set);
    return next;
  });
}

/** Replaces the set at `index` of an exercise, keeping when it was logged. */
export function replaceSet(
  log: WorkoutLog,
  exerciseId: string,
  index: number,
  set: SetLog,
): WorkoutLog {
  return withSets(log, exerciseId, (sets) => {
    const old = sets[index];
    if (!old) return sets;
    return sets.map((s, i) => (i === index ? timed(set, set.at ?? old.at) : s));
  });
}

/** Takes the set at `index` out of an exercise; the exercise stays, even with none left. */
export function removeSet(log: WorkoutLog, exerciseId: string, index: number): WorkoutLog {
  return withSets(log, exerciseId, (sets) =>
    index >= 0 && index < sets.length ? sets.filter((_, i) => i !== index) : sets,
  );
}

/** `set` logged at `at`, or with no time when `at` is undefined. */
export function timed(set: SetLog, at: Date | undefined): SetLog {
  const { reps, loadKg, seconds, meters } = set;
  return at ? { reps, loadKg, seconds, meters, at } : { reps, loadKg, seconds, meters };
}

/** The longest gap that counts as resting, or as time spent on a set. */
export const LONGEST_GAP_SECONDS = 3600;

/** When an exercise was started: when it was added, else its first timed set. */
export function entryStart(entry: ExerciseLogEntry): Date | null {
  if (entry.at) return entry.at;
  return entry.sets.reduce<Date | null>(
    (min, s) => (s.at && (!min || s.at < min) ? s.at : min),
    null,
  );
}

/**
 * When an exercise of a log was started, as the timeline says it. A log's
 * first exercise that doesn't say (one logged before exercises were timed)
 * started when the log did.
 */
export function entryStartIn(log: WorkoutLog, exerciseId: string): Date | null {
  const index = log.entries.findIndex((e) => e.exerciseId === exerciseId);
  if (index < 0) return null;
  return entryStart(log.entries[index]) ?? (index === 0 ? log.startedAt : null);
}

/** The latest thing timed in the log: an exercise added, or a set logged. */
export function lastActivityAt(log: WorkoutLog): Date | null {
  let latest = lastSetAt(log);
  for (const e of log.entries) if (e.at && (!latest || e.at > latest)) latest = e.at;
  return latest;
}

/**
 * Counts the time since the last thing logged, up to `now`, as time spent
 * working out. Nobody starts or stops a clock: the time adds up as sets
 * are logged. A gap over an hour is a break, and counts for nothing.
 */
export function bankActiveTime(log: WorkoutLog, now: Date): WorkoutLog {
  const last = lastActivityAt(log);
  if (!last) return log;
  const gap = Math.floor((now.getTime() - last.getTime()) / 1000);
  if (gap <= 0 || gap > LONGEST_GAP_SECONDS) return log;
  return { ...log, durationSeconds: log.durationSeconds + gap };
}

/**
 * Moves an exercise to `at` on the timeline. Exercises stay in the order
 * of their times (one with no time stays behind the one before it), and
 * the log starts when its first exercise does.
 */
export function retimeEntry(log: WorkoutLog, exerciseId: string, at: Date): WorkoutLog {
  if (!entryFor(log, exerciseId)) return log;
  const moved = log.entries.map((e) => (e.exerciseId === exerciseId ? { ...e, at } : e));
  let carried = Number.NEGATIVE_INFINITY;
  const entries = moved
    .map((entry, index) => {
      carried = entryStart(entry)?.getTime() ?? carried;
      return { entry, index, time: carried };
    })
    .sort((a, b) => a.time - b.time || a.index - b.index)
    .map((x) => x.entry);
  // With an exercise that doesn't say when it started, the log can only start earlier.
  const starts = entries.map(entryStart);
  const first = Math.min(...starts.map((start) => start?.getTime() ?? log.startedAt.getTime()));
  return { ...log, entries, startedAt: new Date(first) };
}

/** When the latest set was logged, of those that say; null if none does. */
export function lastSetAt(log: WorkoutLog): Date | null {
  let latest: Date | null = null;
  for (const e of log.entries) {
    for (const s of e.sets) if (s.at && (!latest || s.at > latest)) latest = s.at;
  }
  return latest;
}

/** `log` without the exercises that have no sets: what was actually done. */
export function withoutEmptyEntries(log: WorkoutLog): WorkoutLog {
  return log.entries.every((e) => e.sets.length > 0)
    ? log
    : { ...log, entries: log.entries.filter((e) => e.sets.length > 0) };
}

/**
 * A set's numbers alone, as stored: what scores, and what a dispute is
 * about. When it was logged isn't part of that.
 */
export function setNumbersToJson(s: SetLog): JsonMap {
  return { reps: s.reps, loadKg: s.loadKg, seconds: s.seconds, meters: s.meters };
}

function setFromJson(json: JsonMap): SetLog {
  return timed(
    {
      reps: intOrNullFromJson(json['reps']),
      loadKg: numberOrNullFromJson(json['loadKg']),
      seconds: intOrNullFromJson(json['seconds']),
      meters: intOrNullFromJson(json['meters']),
    },
    dateTimeOrNullFromJson(json['at']) ?? undefined,
  );
}

/** Unknown or missing kinds decode as null: the distance then simply doesn't score. */
export function distanceKindFromJson(raw: unknown): DistanceKind | null {
  return typeof raw === 'string' && (DISTANCE_KINDS as readonly string[]).includes(raw)
    ? (raw as DistanceKind)
    : null;
}

export function entryFromJson(json: JsonMap): ExerciseLogEntry {
  const exerciseId = requireString(json['exerciseId'], 'exerciseId');
  return {
    exerciseId,
    exerciseName: stringOrNull(json['exerciseName']) ?? exerciseId,
    track: enumFromJson(LOG_TRACKS, json['track'], 'reps'),
    takesLoad: json['takesLoad'] === true,
    distanceKind: distanceKindFromJson(json['distanceKind']),
    sets: mapListFromJson(json['sets']).map(setFromJson),
    rpe: intOrNullFromJson(json['rpe']),
    notes: stringOrNull(json['notes']),
    ...at(dateTimeOrNullFromJson(json['at'])),
  };
}

/** The `at` of an entry, as a property only when there is one. */
function at(when: Date | null): { at?: Date } {
  return when ? { at: when } : {};
}

export function entryToJson(e: ExerciseLogEntry): JsonMap {
  return {
    exerciseId: e.exerciseId,
    exerciseName: e.exerciseName,
    track: e.track,
    takesLoad: e.takesLoad,
    distanceKind: e.distanceKind,
    sets: e.sets.map((s) =>
      s.at ? { ...setNumbersToJson(s), at: dateTimeToJson(s.at) } : setNumbersToJson(s),
    ),
    rpe: e.rpe,
    notes: e.notes,
    ...(e.at ? { at: dateTimeToJson(e.at) } : {}),
  };
}

export function workoutLogFromJson(json: JsonMap): WorkoutLog {
  return {
    id: requireString(json['id'], 'id'),
    peachId: requireString(json['peachId'], 'peachId'),
    startedAt: dateTimeFromJson(json['startedAt']),
    completedAt: dateTimeOrNullFromJson(json['completedAt']),
    status: enumFromJson(WORKOUT_LOG_STATUSES, json['status'], 'inProgress'),
    entries: mapListFromJson(json['entries']).map(entryFromJson),
    durationSeconds: intFromJson(json['durationSeconds']),
    timerStartedAt: dateTimeOrNullFromJson(json['timerStartedAt']),
    notes: stringOrNull(json['notes']),
    sharedWith: stringListFromJson(json['sharedWith']),
  };
}

export function workoutLogToJson(log: WorkoutLog): JsonMap {
  return {
    id: log.id,
    peachId: log.peachId,
    startedAt: dateTimeToJson(log.startedAt),
    completedAt: log.completedAt ? dateTimeToJson(log.completedAt) : null,
    status: log.status,
    entries: log.entries.map(entryToJson),
    durationSeconds: log.durationSeconds,
    timerStartedAt: log.timerStartedAt ? dateTimeToJson(log.timerStartedAt) : null,
    notes: log.notes,
    sharedWith: [...log.sharedWith],
  };
}
