import { localDate } from '../../../domain/core/local-date';
import {
  exerciseLogEntry,
  ExerciseLogEntry,
  setLog,
  WorkoutLog,
  workoutLog,
} from '../../../domain/models/workout-log';
import { personalRecords, workoutsPerWeek } from './personal-stats';

describe('personal stats', () => {
  // Local noon, so the week a log falls in doesn't depend on the test machine's zone.
  const at = (month: number, day: number) => new Date(2026, month - 1, day, 12);
  const log = (id: string, on: Date, entries: ExerciseLogEntry[], submitted = true): WorkoutLog =>
    workoutLog({
      id,
      peachId: 'p',
      startedAt: on,
      entries,
      status: submitted ? 'submitted' : 'inProgress',
    });
  const squat = (reps: number, loadKg: number) =>
    exerciseLogEntry({
      exerciseId: 'bb-back-squat',
      exerciseName: 'Back Squat',
      sets: [setLog({ reps, loadKg })],
    });
  const run = (km: number) =>
    exerciseLogEntry({
      exerciseId: 'bw-run',
      exerciseName: 'Run',
      distanceKind: 'runWalk',
      sets: [setLog({ meters: km * 1000, seconds: km * 330 })],
    });
  const thisWeek = localDate(2026, 10, 12);

  it('counts finished workouts per week, newest first', () => {
    const weeks = workoutsPerWeek(
      [
        log('a', at(10, 12), [run(5)]),
        log('b', at(10, 6), [run(5)]),
        log('c', at(10, 7), [run(5)]),
        log('d', at(10, 13), [run(5)], false),
      ],
      thisWeek,
      3,
    );
    expect(weeks).toEqual([
      { monday: '2026-10-12', count: 1 },
      { monday: '2026-10-05', count: 2 },
      { monday: '2026-09-28', count: 0 },
    ]);
  });

  it('finds the heaviest lifts, longest sessions and most reps', () => {
    const records = personalRecords([
      log('1', at(10, 1), [squat(5, 100), run(5)]),
      log('2', at(10, 3), [squat(8, 100), run(12)]),
      log('3', at(10, 5), [
        squat(3, 90),
        exerciseLogEntry({
          exerciseId: 'bw-push-up',
          exerciseName: 'Push Up',
          sets: [setLog({ reps: 40 })],
        }),
      ]),
      log('4', at(10, 7), [squat(1, 140)], false),
    ]);
    // More reps at the same weight beats the first time it was lifted.
    expect(records.lifts).toEqual([
      { exerciseId: 'bb-back-squat', name: 'Back Squat', loadKg: 100, reps: 8, on: at(10, 3) },
    ]);
    expect(records.distances).toEqual([{ kind: 'runWalk', amount: 12, on: at(10, 3) }]);
    expect(records.reps).toEqual({ name: 'Push Up', reps: 40, on: at(10, 5) });
    expect(personalRecords([])).toEqual({ lifts: [], distances: [], reps: null });
  });
});
