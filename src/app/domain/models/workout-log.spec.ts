import {
  addEntry,
  addSet,
  bankActiveTime,
  elapsedSeconds,
  entryFor,
  entryStart,
  entryStartIn,
  entryToJson,
  exerciseLogEntry,
  lastActivityAt,
  lastSetAt,
  LONGEST_GAP_SECONDS,
  pauseTimer,
  removeSet,
  replaceSet,
  resumeTimer,
  retimeEntry,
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

  it('times an exercise from when it was added, else from its first timed set', () => {
    expect(entryStart(squat)).toBeNull();
    const done = {
      ...squat,
      sets: [setLog({ reps: 5, at: t(90) }), setLog({ reps: 5, at: t(60) })],
    };
    expect(entryStart(done)).toEqual(t(60));
    expect(entryStart({ ...done, at: t(30) })).toEqual(t(30));
    // A log's first exercise that doesn't say started when the log did.
    expect(entryStartIn(started, 'squat')).toEqual(t(0));
    expect(entryStartIn(started, 'plank')).toBeNull();
    expect(entryStartIn(started, 'nope')).toBeNull();
    expect(entryStartIn(addEntry(empty, { ...plank, at: t(45) }), 'plank')).toEqual(t(45));

    // When an exercise was added is stored only when it says.
    const log = addEntry(addEntry(empty, { ...squat, at: t(30) }), plank);
    const [timed, untimed] = log.entries.map(entryToJson);
    expect(timed['at']).toBe(t(30).toISOString());
    expect('at' in untimed).toBe(false);
    expect(workoutLogFromJson(workoutLogToJson(log))).toEqual(log);
  });

  it('adds up time spent as things are logged, breaks aside', () => {
    // Nothing timed yet: nothing to count from.
    expect(bankActiveTime(started, t(600))).toBe(started);
    let log = addEntry(empty, { ...squat, at: t(0) });
    expect(lastActivityAt(log)).toEqual(t(0));
    // From the exercise being added to its first set, then set to set.
    log = addSet(bankActiveTime(log, t(70)), 'squat', setLog({ reps: 5, at: t(70) }));
    log = addSet(bankActiveTime(log, t(200)), 'squat', setLog({ reps: 5, at: t(200) }));
    expect(log.durationSeconds).toBe(200);
    expect(lastActivityAt(log)).toEqual(t(200));
    // An exercise added later is the latest thing done.
    log = addEntry(log, { ...plank, at: t(260) });
    expect(lastActivityAt(log)).toEqual(t(260));
    expect(bankActiveTime(log, t(300)).durationSeconds).toBe(240);
    // An hour is the longest a gap counts; past it is a break. Nor does time run backwards.
    expect(bankActiveTime(log, t(260 + LONGEST_GAP_SECONDS)).durationSeconds).toBe(
      200 + LONGEST_GAP_SECONDS,
    );
    expect(bankActiveTime(log, t(261 + LONGEST_GAP_SECONDS))).toBe(log);
    expect(bankActiveTime(log, t(100))).toBe(log);
  });

  it('moves an exercise to its time on the timeline, and starts the log with its first', () => {
    const run = exerciseLogEntry({
      exerciseId: 'run',
      exerciseName: 'Run',
      track: 'distance',
      sets: [],
    });
    const at = (...ids: string[]) => ids;
    const order = (log: { entries: readonly { exerciseId: string }[] }) =>
      log.entries.map((e) => e.exerciseId);
    let log = workoutLog({ id: 'l', peachId: 'p', startedAt: t(600) });
    log = addEntry(log, { ...squat, at: t(600) });
    log = addEntry(log, { ...plank, at: t(1200) });
    log = addEntry(log, { ...run, at: t(1800) });

    // Later than the next: it goes after it.
    const later = retimeEntry(log, 'squat', t(1500));
    expect(order(later)).toEqual(at('plank', 'squat', 'run'));
    expect(entryFor(later, 'squat')!.at).toEqual(t(1500));
    expect(later.startedAt).toEqual(t(1200));
    // Earlier than the first: it leads, and the log starts with it.
    const earlier = retimeEntry(log, 'run', t(0));
    expect(order(earlier)).toEqual(at('run', 'squat', 'plank'));
    expect(earlier.startedAt).toEqual(t(0));
    // The same time as another: it keeps its place.
    expect(order(retimeEntry(log, 'plank', t(600)))).toEqual(at('squat', 'plank', 'run'));
    // Sets and all else are as they were.
    const done = addSet(log, 'plank', setLog({ seconds: 45, at: t(1300) }));
    expect(entryFor(retimeEntry(done, 'plank', t(100)), 'plank')!.sets).toEqual(
      entryFor(done, 'plank')!.sets,
    );
    expect(retimeEntry(log, 'nope', t(0))).toBe(log);

    // Exercises that don't say when they started stay behind the one before
    // them, and the log doesn't start later for their sake.
    const old = addEntry(
      addEntry(addEntry(workoutLog({ id: 'o', peachId: 'p', startedAt: t(600) }), squat), plank),
      run,
    );
    const fixed = retimeEntry(old, 'run', t(900));
    expect(order(fixed)).toEqual(at('squat', 'plank', 'run'));
    expect(fixed.startedAt).toEqual(t(600));
    expect(order(retimeEntry(old, 'squat', t(900)))).toEqual(at('squat', 'plank', 'run'));
    expect(retimeEntry(old, 'plank', t(300)).startedAt).toEqual(t(300));
  });
});
