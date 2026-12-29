import {
  addEntry,
  addSet,
  elapsedSeconds,
  entryFor,
  entryToJson,
  exerciseLogEntry,
  lastSetAt,
  pauseTimer,
  removeSet,
  replaceSet,
  resumeTimer,
  setLog,
  setNumbersToJson,
  totalSets,
  withoutEmptyEntries,
  workoutLog,
  workoutLogFromJson,
  workoutLogToJson,
} from './workout-log';

describe('the workout clock', () => {
  const t = (seconds: number) => new Date(Date.UTC(2026, 9, 10, 9) + seconds * 1000);
  const log = workoutLog({ id: 'l', peachId: 'p', startedAt: t(0), timerStartedAt: t(0) });

  it('runs while the log is open and banks time when paused', () => {
    expect(elapsedSeconds(log, t(90))).toBe(90);
    const paused = pauseTimer(log, t(90));
    expect(paused).toMatchObject({ durationSeconds: 90, timerStartedAt: null });
    // Time while paused (the screen closed) doesn't count.
    expect(elapsedSeconds(paused, t(600))).toBe(90);
    const resumed = resumeTimer(paused, t(600));
    expect(elapsedSeconds(resumed, t(630))).toBe(120);
  });

  it('pausing a paused clock or resuming a running one changes nothing', () => {
    expect(resumeTimer(log, t(50))).toBe(log);
    const paused = pauseTimer(log, t(10));
    expect(pauseTimer(paused, t(20))).toBe(paused);
  });
});

describe('entries say how they are logged', () => {
  it('defaults to what the sets record', () => {
    const entry = (sets: Parameters<typeof setLog>[0][]) =>
      exerciseLogEntry({ exerciseId: 'x', sets: sets.map(setLog) });
    expect(entry([{ reps: 5, loadKg: 20 }])).toMatchObject({ track: 'reps', takesLoad: true });
    expect(entry([{ reps: 5 }])).toMatchObject({ track: 'reps', takesLoad: false });
    expect(entry([{ seconds: 30 }]).track).toBe('time');
    expect(entry([{ meters: 400, seconds: 90 }]).track).toBe('distance');
  });
});

describe('a workout, a set at a time', () => {
  const t = (seconds: number) => new Date(Date.UTC(2026, 9, 10, 9) + seconds * 1000);
  const squat = exerciseLogEntry({
    exerciseId: 'squat',
    exerciseName: 'Squat',
    track: 'reps',
    takesLoad: true,
    sets: [],
  });
  const plank = exerciseLogEntry({
    exerciseId: 'plank',
    exerciseName: 'Plank',
    track: 'time',
    sets: [],
  });
  const empty = workoutLog({ id: 'l', peachId: 'p', startedAt: t(0) });
  const started = addEntry(addEntry(empty, squat), plank);

  it('takes exercises in the order they are added, once each', () => {
    expect(started.entries.map((e) => e.exerciseId)).toEqual(['squat', 'plank']);
    // One already there stays as it is, sets and all.
    const withSet = addSet(started, 'squat', setLog({ reps: 5, loadKg: 60 }));
    expect(addEntry(withSet, squat)).toBe(withSet);
    // Put back where it was, as Undo does.
    const row = exerciseLogEntry({ exerciseId: 'row', sets: [setLog({ reps: 8 })] });
    expect(addEntry(started, row, 1).entries.map((e) => e.exerciseId)).toEqual([
      'squat',
      'row',
      'plank',
    ]);
  });

  it('adds, changes and removes sets', () => {
    let log = addSet(started, 'squat', setLog({ reps: 5, loadKg: 60, at: t(60) }));
    log = addSet(log, 'squat', setLog({ reps: 4, loadKg: 60, at: t(240) }));
    expect(entryFor(log, 'squat')?.sets.map((s) => s.reps)).toEqual([5, 4]);
    expect(totalSets(log)).toBe(2);

    // A changed set keeps when it was logged.
    log = replaceSet(log, 'squat', 1, setLog({ reps: 5, loadKg: 62.5 }));
    expect(entryFor(log, 'squat')?.sets[1]).toEqual({
      reps: 5,
      loadKg: 62.5,
      seconds: null,
      meters: null,
      at: t(240),
    });

    // A set goes back where it was.
    const without = removeSet(log, 'squat', 0);
    expect(entryFor(without, 'squat')?.sets.map((s) => s.reps)).toEqual([5]);
    const back = addSet(without, 'squat', setLog({ reps: 5, loadKg: 60, at: t(60) }), 0);
    expect(back).toEqual(log);
  });

  it('leaves the log alone when the exercise or set is not there', () => {
    expect(addSet(started, 'nope', setLog({ reps: 5 }))).toBe(started);
    expect(replaceSet(started, 'squat', 3, setLog({ reps: 5 }))).toBe(started);
    expect(removeSet(started, 'squat', 0)).toBe(started);
  });

  it('keeps an exercise with no sets until the workout is finished', () => {
    const log = addSet(started, 'squat', setLog({ reps: 5, loadKg: 60 }));
    const emptied = removeSet(log, 'squat', 0);
    expect(emptied.entries.map((e) => e.exerciseId)).toEqual(['squat', 'plank']);
    expect(withoutEmptyEntries(log).entries.map((e) => e.exerciseId)).toEqual(['squat']);
    expect(withoutEmptyEntries(emptied).entries).toEqual([]);
    // Nothing to drop: the same log.
    const full = withoutEmptyEntries(log);
    expect(withoutEmptyEntries(full)).toBe(full);
  });

  it('knows when the last set was logged', () => {
    expect(lastSetAt(started)).toBeNull();
    let log = addSet(started, 'squat', setLog({ reps: 5, at: t(60) }));
    log = addSet(log, 'plank', setLog({ seconds: 45, at: t(200) }));
    // An earlier exercise picked up again: its set is the latest.
    log = addSet(log, 'squat', setLog({ reps: 5, at: t(320) }));
    expect(lastSetAt(log)).toEqual(t(320));
    // Sets added afterwards carry no time.
    expect(lastSetAt(addSet(started, 'squat', setLog({ reps: 5 })))).toBeNull();
  });

  it('stores when a set was logged only when it has one', () => {
    let log = addSet(started, 'squat', setLog({ reps: 5, loadKg: 60, at: t(60) }));
    log = addSet(log, 'squat', setLog({ reps: 5, loadKg: 60 }));
    const [timed, untimed] = entryToJson(entryFor(log, 'squat')!)['sets'] as Record<
      string,
      unknown
    >[];
    expect(timed['at']).toBe(t(60).toISOString());
    expect('at' in untimed).toBe(false);
    expect(workoutLogFromJson(workoutLogToJson(log))).toEqual(log);
    // What a dispute is about is the numbers alone.
    expect(setNumbersToJson(setLog({ reps: 5, loadKg: 60, at: t(60) }))).toEqual({
      reps: 5,
      loadKg: 60,
      seconds: null,
      meters: null,
    });
  });
});
