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
 * The session times itself: the clock starts when the Peach starts the
 * workout (or logs its first set), runs while the log screen is open
 * (`timerStartedAt` is set) and pauses when it is not, banking the time in
 * `durationSeconds`.
 *
 * While it is a draft, a log can carry a `plan`: the exercises the Peach
 * means to do and their target sets, which they then tick off one set at a
 * time. Only sets actually done go in `entries`, so only they score; the
 * plan is private and is dropped on submit.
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
  /**
   * What the Peach means to do, in order: per exercise, the target sets.
   * The n-th set logged for an exercise is its n-th planned set.
   */
  readonly plan: readonly ExerciseLogEntry[];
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
    plan: [],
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

/**
 * Returns a copy with `entry` replacing any existing entry for the same
 * exercise; a new one goes last, or at `at` (putting one back where it was).
 */
export function upsertEntry(log: WorkoutLog, entry: ExerciseLogEntry, at?: number): WorkoutLog {
  const i = log.entries.findIndex((e) => e.exerciseId === entry.exerciseId);
  const entries = [...log.entries];
  if (i >= 0) entries[i] = entry;
  else entries.splice(at === undefined || at < 0 ? entries.length : at, 0, entry);
  return { ...log, entries };
}

/** Returns a copy without the entry for `exerciseId`. */
export function removeEntry(log: WorkoutLog, exerciseId: string): WorkoutLog {
  return { ...log, entries: log.entries.filter((e) => e.exerciseId !== exerciseId) };
}

export function totalSets(log: WorkoutLog): number {
  return log.entries.reduce((n, e) => n + e.sets.length, 0);
}

// ── The plan ──────────────────────────────────────────────────────────────

export function plannedFor(log: WorkoutLog, exerciseId: string): ExerciseLogEntry | undefined {
  return log.plan.find((e) => e.exerciseId === exerciseId);
}

/** Sets done so far of an exercise. */
export function doneCount(log: WorkoutLog, exerciseId: string): number {
  return entryFor(log, exerciseId)?.sets.length ?? 0;
}

/** The next set to do: the first planned exercise with sets left, and which set. */
export interface NextSet {
  readonly exercise: ExerciseLogEntry;
  /** Index into `exercise.sets`. */
  readonly index: number;
}

export function nextPlannedSet(log: WorkoutLog): NextSet | null {
  for (const exercise of log.plan) {
    const index = doneCount(log, exercise.exerciseId);
    if (index < exercise.sets.length) return { exercise, index };
  }
  return null;
}

/** Planned sets done, and planned in all. */
export function planProgress(log: WorkoutLog): { done: number; total: number } {
  let done = 0;
  let total = 0;
  for (const e of log.plan) {
    total += e.sets.length;
    done += Math.min(e.sets.length, doneCount(log, e.exerciseId));
  }
  return { done, total };
}

/**
 * Adds an exercise to the plan (at the end, or at `at` to put one back
 * where it was), or replaces its target sets where it is.
 */
export function upsertPlanned(log: WorkoutLog, planned: ExerciseLogEntry, at?: number): WorkoutLog {
  const i = log.plan.findIndex((e) => e.exerciseId === planned.exerciseId);
  const plan = [...log.plan];
  if (i >= 0) plan[i] = planned;
  else if (at === undefined) plan.push(planned);
  else plan.splice(Math.max(0, Math.min(at, plan.length)), 0, planned);
  return { ...log, plan };
}

export function removePlanned(log: WorkoutLog, exerciseId: string): WorkoutLog {
  return { ...log, plan: log.plan.filter((e) => e.exerciseId !== exerciseId) };
}

/**
 * Puts the plan in the order of `exerciseIds`, which decides what's next;
 * planned exercises it leaves out keep their order after those it names.
 */
export function reorderPlan(log: WorkoutLog, exerciseIds: readonly string[]): WorkoutLog {
  const left = new Map(log.plan.map((e) => [e.exerciseId, e]));
  const ordered = exerciseIds.flatMap((id) => {
    const e = left.get(id);
    left.delete(id);
    return e ? [e] : [];
  });
  return { ...log, plan: [...ordered, ...left.values()] };
}

/**
 * Puts every logged exercise in the plan (as done), so a draft logged
 * before plans existed, or partly logged, reads as one list.
 */
export function planCoveringEntries(log: WorkoutLog): WorkoutLog {
  const missing = log.entries.filter((e) => !plannedFor(log, e.exerciseId));
  return missing.length === 0 ? log : { ...log, plan: [...log.plan, ...missing] };
}

/** Drops the next planned set of an exercise (and the exercise, if nothing is left of it). */
export function skipPlannedSet(log: WorkoutLog, exerciseId: string): WorkoutLog {
  const planned = plannedFor(log, exerciseId);
  if (!planned) return log;
  const index = doneCount(log, exerciseId);
  if (index >= planned.sets.length) return log;
  const sets = planned.sets.filter((_, i) => i !== index);
  if (sets.length === 0) return removePlanned(log, exerciseId);
  return upsertPlanned(log, { ...planned, sets });
}

/**
 * Records a set done of a planned exercise. A different weight than planned
 * becomes the working weight: the sets still to come that were planned at
 * the old weight move to the new one, so going up is dialled once.
 */
export function logPlannedSet(log: WorkoutLog, exerciseId: string, set: SetLog): WorkoutLog {
  const planned = plannedFor(log, exerciseId);
  const entry = entryFor(log, exerciseId);
  const base = entry ?? (planned ? { ...planned, sets: [], rpe: null, notes: null } : undefined);
  if (!base) return log;
  const logged = upsertEntry(log, { ...base, sets: [...base.sets, set] });
  const index = base.sets.length;
  const target = planned?.sets[index];
  if (!planned || !target || !planned.takesLoad || target.loadKg === set.loadKg) return logged;
  const sets = planned.sets.map((s, i) =>
    i > index && s.loadKg === target.loadKg ? { ...s, loadKg: set.loadKg } : s,
  );
  return upsertPlanned(logged, { ...planned, sets });
}

/** Takes back the last set done of an exercise. */
export function unlogLastSet(log: WorkoutLog, exerciseId: string): WorkoutLog {
  const entry = entryFor(log, exerciseId);
  if (!entry) return log;
  if (entry.sets.length <= 1) return removeEntry(log, exerciseId);
  return upsertEntry(log, { ...entry, sets: entry.sets.slice(0, -1) });
}

function setFromJson(json: JsonMap): SetLog {
  return {
    reps: intOrNullFromJson(json['reps']),
    loadKg: numberOrNullFromJson(json['loadKg']),
    seconds: intOrNullFromJson(json['seconds']),
    meters: intOrNullFromJson(json['meters']),
  };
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
  };
}

export function entryToJson(e: ExerciseLogEntry): JsonMap {
  return {
    exerciseId: e.exerciseId,
    exerciseName: e.exerciseName,
    track: e.track,
    takesLoad: e.takesLoad,
    distanceKind: e.distanceKind,
    sets: e.sets.map((s) => ({
      reps: s.reps,
      loadKg: s.loadKg,
      seconds: s.seconds,
      meters: s.meters,
    })),
    rpe: e.rpe,
    notes: e.notes,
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
    plan: mapListFromJson(json['plan']).map(entryFromJson),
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
    plan: log.plan.map(entryToJson),
  };
}
