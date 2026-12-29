import { firstValueFrom } from 'rxjs';

import { AppContainer } from '../app/application/app-container';
import { DomainError } from '../app/application/errors';
import { localDate } from '../app/domain/core/local-date';
import { Crate } from '../app/domain/models/crate';
import { peach } from '../app/domain/models/peach';
import { SESSION_TIME } from '../app/domain/models/dispute';
import { botId, BotLevel, MAX_BOTS } from '../app/domain/models/bot';
import { categoryWeights, DEFAULT_RULES, ScoringRules } from '../app/domain/models/scoring';
import { involves, isBye, winnerId } from '../app/domain/models/season';
import { played } from '../app/domain/models/score';
import {
  exerciseLogEntry,
  isSubmitted,
  loggableFromEntry,
  setLog,
  WorkoutLog,
} from '../app/domain/models/workout-log';
import { DemoSeeder } from '../app/data/demo/demo-seeder';

/**
 * The full application-level behaviour, run against every backend.
 * `create` must return a fresh, empty container each time, telling the
 * time with `clock`.
 */
export function runLifecycleSuite(
  backend: string,
  create: (clock: () => Date) => AppContainer | Promise<AppContainer>,
) {
  /** Saturday 10 October 2026, 09:00 UTC. */
  const now = new Date(Date.UTC(2026, 9, 10, 9));
  const utc = (month: number, day: number, hour = 0) =>
    new Date(Date.UTC(2026, month - 1, day, hour));
  let app: AppContainer;
  /** What the container's clock says; tests move it. */
  let clockNow = now;

  beforeEach(async () => {
    clockNow = now;
    app = await create(() => clockNow);
    for (const id of ['a', 'b', 'c']) {
      await app.peaches.save(peach({ id, displayName: id, createdAt: now }));
    }
  });

  async function crateWithMembers(ids: string[], name = 'Test Crate'): Promise<Crate> {
    const crate = await app.crateService.createCrate({ ownerPeachId: ids[0], name, now });
    for (const id of ids.slice(1))
      await app.crateService.joinByInviteCode(crate.inviteCode, id, now);
    return crate;
  }

  const run = (km: number) =>
    exerciseLogEntry({
      exerciseId: 'bw-run',
      exerciseName: 'Run',
      distanceKind: 'runWalk',
      sets: [setLog({ meters: km * 1000, seconds: km * 330 })],
    });
  const squats = (reps: number, loadKg: number) =>
    exerciseLogEntry({
      exerciseId: 'bb-back-squat',
      exerciseName: 'Back Squat',
      sets: [setLog({ reps, loadKg })],
    });

  /** Logs and submits one hour-long session at `at`. */
  async function logSession(peachId: string, at: Date, ...entries: ReturnType<typeof run>[]) {
    const log = await app.loggingService.startLog(peachId, at);
    for (const e of entries) await app.loggingService.recordEntry(log.id, e);
    return app.loggingService.submit(log.id, new Date(at.getTime() + 3_600_000));
  }

  /** A ballot of `weights`. */
  const rules = (weights: Parameters<typeof categoryWeights>[0]): ScoringRules => ({
    weights: categoryWeights(weights),
  });

  describe(`${backend} CrateService`, () => {
    it('creates a crate with the owner as a member and an invite code', async () => {
      const crate = await crateWithMembers(['a']);
      expect(crate.inviteCode).toHaveLength(6);
      const members = await app.crateService.activeMembers(crate.id);
      expect(members.map((m) => [m.peachId, m.role])).toEqual([['a', 'owner']]);
    });

    it('joining is idempotent and case-insensitive', async () => {
      const crate = await crateWithMembers(['a']);
      await app.crateService.joinByInviteCode(crate.inviteCode.toLowerCase(), 'b', now);
      await app.crateService.joinByInviteCode(crate.inviteCode, 'b', now);
      expect(await app.crateService.activeMembers(crate.id)).toHaveLength(2);
    });

    it('rejects unknown invite codes and blank names', async () => {
      await expect(app.crateService.joinByInviteCode('NOPE', 'a', now)).rejects.toBeInstanceOf(
        DomainError,
      );
      await expect(
        app.crateService.createCrate({ ownerPeachId: 'a', name: '  ', now }),
      ).rejects.toBeInstanceOf(DomainError);
    });

    it('members can leave and rejoin; owners cannot leave', async () => {
      const crate = await crateWithMembers(['a', 'b']);
      await app.crateService.leave(crate.id, 'b');
      expect(await app.crateService.activeMembers(crate.id)).toHaveLength(1);
      await app.crateService.joinByInviteCode(crate.inviteCode, 'b', now);
      expect(await app.crateService.activeMembers(crate.id)).toHaveLength(2);
      await expect(app.crateService.leave(crate.id, 'a')).rejects.toBeInstanceOf(DomainError);
    });

    it('only the owner deletes a Crate, and its Seasons go with it; workouts stay', async () => {
      const crate = await crateWithMembers(['a', 'b']);
      const season = await app.seasonService.createSeason({
        crate,
        name: 'S',
        startWeek: localDate(2026, 10, 5),
        weeks: 2,
        now,
      });
      const log = await logSession('b', utc(10, 9, 8), run(5));
      expect(log.sharedWith).toEqual([crate.id]);
      await expect(app.crateService.deleteCrate(crate.id, 'b')).rejects.toBeInstanceOf(DomainError);

      await app.crateService.deleteCrate(crate.id, 'a');
      expect(await app.crates.getById(crate.id)).toBeNull();
      expect(await app.crates.getByInviteCode(crate.inviteCode)).toBeNull();
      expect(await app.crates.membershipsOf(crate.id)).toEqual([]);
      expect(await firstValueFrom(app.crates.watchCratesFor('b'))).toEqual([]);
      expect(await app.seasons.getById(season.id)).toBeNull();
      expect(await app.seasons.roundsOf(season.id)).toEqual([]);
      expect(await app.seasons.matchupsFor('b')).toEqual([]);

      // Their own workout is untouched, and can still be edited and deleted.
      const edited = await app.loggingService.recordEntry(log.id, run(6));
      expect(edited.sharedWith).toEqual([]);
      await app.loggingService.deleteLog(log.id, 'b');
      await app.seasonService.syncPeach('b', now);
    });

    it('watchCratesFor reflects memberships', async () => {
      const crate = await crateWithMembers(['a', 'b']);
      const first = await firstValueFrom(app.crates.watchCratesFor('b'));
      expect(first.map((c) => c.id)).toEqual([crate.id]);
      expect(await firstValueFrom(app.crates.watchCratesFor('c'))).toEqual([]);
    });
  });

  describe(`${backend} LoggingService`, () => {
    it('logs solo and shares the submitted log, and its exercises, with every active crate', async () => {
      const one = await crateWithMembers(['a', 'b'], 'One');
      const two = await crateWithMembers(['a'], 'Two');
      const three = await crateWithMembers(['b', 'a'], 'Three');
      await app.crateService.leave(three.id, 'a');

      const log = await app.loggingService.startLog('a', now);
      expect(await app.loggingService.currentLog('a')).toEqual(log);
      await app.loggingService.recordEntry(log.id, run(5));
      const submitted = await app.loggingService.submit(log.id, utc(10, 10, 10));
      expect(isSubmitted(submitted)).toBe(true);
      expect(submitted.completedAt).toEqual(utc(10, 10, 10));
      // The clock ran from 09:00 to 10:00 and stopped.
      expect(submitted.durationSeconds).toBe(3600);
      expect(submitted.timerStartedAt).toBeNull();
      expect(submitted.sharedWith).toEqual([one.id, two.id].sort());
      expect(await app.loggingService.currentLog('a')).toBeNull();

      const week = (crateId: string) =>
        app.logs.sharedWith(crateId, utc(10, 5), utc(10, 12)).then((ls) => ls.map((l) => l.id));
      expect(await week(one.id)).toEqual([log.id]);
      expect(await week(two.id)).toEqual([log.id]);
      expect(await week(three.id)).toEqual([]);
      // Outside the range nothing is returned.
      expect(await app.logs.sharedWith(one.id, utc(10, 12), utc(10, 19))).toEqual([]);
      expect((await app.logs.recentlySharedWith(one.id, 5)).map((l) => l.id)).toEqual([log.id]);
      expect((await app.logs.getShared(one.id, log.id))?.id).toBe(log.id);
      expect(await app.logs.getShared(three.id, log.id)).toBeNull();

      // Its exercises are shared too, tagged with who logged them.
      const shared = await app.logs.exercisesSharedWith(one.id);
      expect(shared.map((e) => [e.peachId, e.exercise.id, e.exercise.track])).toEqual([
        ['a', 'bw-run', 'distance'],
      ]);
      expect((await app.loggingService.crateExercises('b')).map((e) => e.exercise.id)).toEqual([
        'bw-run',
      ]);
      expect(await app.loggingService.crateExercises('c')).toEqual([]);
    });

    it('one workout at a time, its clock running while the Workout tab is open', async () => {
      // Nothing under way, nothing to resume.
      expect(await app.loggingService.resumeDraft('a', utc(10, 6, 7))).toBeNull();
      const opened = await app.loggingService.startLog('a', utc(10, 8, 18));
      expect(opened.timerStartedAt).toEqual(utc(10, 8, 18));
      // Starting again carries on with the one under way.
      expect((await app.loggingService.startLog('a', utc(10, 8, 19))).id).toBe(opened.id);
      await app.loggingService.recordEntry(opened.id, run(3));
      // Leaving the screen for an hour pauses it; coming back resumes it.
      const paused = await app.loggingService.pauseTimer(
        opened.id,
        new Date(utc(10, 8, 18).getTime() + 600_000),
      );
      expect(paused.durationSeconds).toBe(600);
      const resumed = (await app.loggingService.resumeDraft('a', utc(10, 8, 20)))!;
      expect(resumed.startedAt).toEqual(utc(10, 8, 18));
      expect(resumed.timerStartedAt).toEqual(utc(10, 8, 20));
      const done = await app.loggingService.submit(
        opened.id,
        new Date(utc(10, 8, 20).getTime() + 300_000),
      );
      expect(done.durationSeconds).toBe(900);
    });

    it('logs a workout a set at a time, each one timed', async () => {
      const squat = loggableFromEntry(squats(5, 100));
      const running = loggableFromEntry(run(5));
      const minutes = (n: number) => new Date(utc(10, 10, 9).getTime() + n * 60_000);
      const draft = await app.loggingService.startLog('a', utc(10, 10, 9));
      await app.loggingService.addExercise(draft.id, squat);
      await app.loggingService.addExercise(draft.id, running);
      // Adding one that's there already changes nothing.
      const same = await app.loggingService.addExercise(draft.id, squat);
      expect(same.entries.map((e) => [e.exerciseId, e.sets.length])).toEqual([
        ['bb-back-squat', 0],
        ['bw-run', 0],
      ]);

      const set = (reps: number) => setLog({ reps, loadKg: 100 });
      await app.loggingService.logSet(draft.id, squat, set(5), minutes(2));
      await app.loggingService.logSet(draft.id, squat, set(3), minutes(5));
      const logged = await app.loggingService.logSet(draft.id, squat, set(4), minutes(8));
      expect(logged.entries[0].sets.map((s) => [s.reps, s.at])).toEqual([
        [5, minutes(2)],
        [3, minutes(5)],
        [4, minutes(8)],
      ]);

      // A set is corrected in place, keeping its time.
      const fixed = await app.loggingService.updateSet(draft.id, squat.id, 1, set(6));
      expect(fixed.entries[0].sets[1]).toMatchObject({ reps: 6, at: minutes(5) });
      // One is taken out, and put back where it was.
      const without = await app.loggingService.removeSet(draft.id, squat.id, 0);
      expect(without.entries[0].sets.map((s) => s.reps)).toEqual([6, 4]);
      const back = await app.loggingService.logSet(
        draft.id,
        squat,
        logged.entries[0].sets[0],
        minutes(9),
        0,
      );
      expect(back.entries[0].sets.map((s) => [s.reps, s.at])).toEqual([
        [5, minutes(2)],
        [6, minutes(5)],
        [4, minutes(8)],
      ]);

      // A set of an exercise not added yet adds it.
      const plank = { id: 'bw-plank', name: 'Plank', track: 'time', takesLoad: false } as const;
      const more = await app.loggingService.logSet(
        draft.id,
        { ...plank, distanceKind: null },
        setLog({ seconds: 45 }),
        minutes(12),
      );
      expect(more.entries.map((e) => e.exerciseId)).toEqual([
        'bb-back-squat',
        'bw-run',
        'bw-plank',
      ]);

      await expect(
        app.loggingService.logSet(draft.id, squat, setLog({ reps: 5000 }), now),
      ).rejects.toBeInstanceOf(DomainError);
      await expect(
        app.loggingService.updateSet(draft.id, squat.id, 7, set(5)),
      ).rejects.toBeInstanceOf(DomainError);
      await expect(app.loggingService.removeSet(draft.id, 'nope', 0)).rejects.toBeInstanceOf(
        DomainError,
      );

      // Only what was done is shared: the run added and never done is left out.
      await crateWithMembers(['a', 'b']);
      const submitted = await app.loggingService.submit(draft.id, utc(10, 10, 10));
      expect(submitted.entries.map((e) => e.exerciseId)).toEqual(['bb-back-squat', 'bw-plank']);
      const [shared] = await app.logs.recentlySharedWith(submitted.sharedWith[0], 1);
      expect(shared.entries.map((e) => e.sets.length)).toEqual([3, 1]);
      expect(shared.entries[0].sets[1].at).toEqual(minutes(5));
    });

    it('a workout begins with its first set', async () => {
      // Set up on Sunday night, on screen for ten minutes, then done on Monday.
      const draft = await app.loggingService.startLog('a', utc(10, 11, 22));
      await app.loggingService.addExercise(draft.id, loggableFromEntry(run(5)));
      await app.loggingService.pauseTimer(draft.id, new Date(utc(10, 11, 22).getTime() + 600_000));
      await app.loggingService.resumeDraft('a', utc(10, 12, 7));
      const first = await app.loggingService.logSet(
        draft.id,
        loggableFromEntry(run(5)),
        run(5).sets[0],
        new Date(utc(10, 12, 7).getTime() + 300_000),
      );
      // It started as long ago as its clock has run: 15 minutes before the set.
      expect(first.startedAt).toEqual(new Date(utc(10, 12, 7).getTime() - 600_000));
      // Later sets leave the start where it is.
      const second = await app.loggingService.logSet(
        draft.id,
        loggableFromEntry(run(5)),
        run(5).sets[0],
        utc(10, 12, 8),
      );
      expect(second.startedAt).toEqual(first.startedAt);
    });

    it('a finished workout takes changes a set at a time too', async () => {
      const crate = await crateWithMembers(['a', 'b']);
      const log = await logSession('a', utc(10, 9, 7), run(5), squats(5, 100));
      const squat = loggableFromEntry(squats(5, 100));
      // Sets added afterwards aren't timed.
      const added = await app.loggingService.logSet(
        log.id,
        squat,
        setLog({ reps: 4, loadKg: 100 }),
        now,
      );
      expect(added.entries[1].sets.map((s) => [s.reps, s.at])).toEqual([
        [5, undefined],
        [4, undefined],
      ]);
      expect(added.startedAt).toEqual(log.startedAt);
      await app.loggingService.updateSet(log.id, squat.id, 0, setLog({ reps: 6, loadKg: 100 }));
      const copy = (await app.logs.getShared(crate.id, log.id))!;
      expect(copy.entries[1].sets.map((s) => s.reps)).toEqual([6, 4]);

      // An exercise goes with its last set, but a workout keeps at least one.
      await app.loggingService.removeSet(log.id, squat.id, 0);
      const runOnly = await app.loggingService.removeSet(log.id, squat.id, 0);
      expect(runOnly.entries.map((e) => e.exerciseId)).toEqual(['bw-run']);
      await expect(app.loggingService.removeSet(log.id, 'bw-run', 0)).rejects.toBeInstanceOf(
        DomainError,
      );
      // An exercise comes back where it was.
      const restored = await app.loggingService.recordEntry(log.id, squats(5, 100), 0);
      expect(restored.entries.map((e) => e.exerciseId)).toEqual(['bb-back-squat', 'bw-run']);
    });

    it('a day is logged as it goes: shared from its first set, its time adding up', async () => {
      const crate = await crateWithMembers(['a', 'b']);
      const squat = loggableFromEntry(squats(5, 100));
      const at = (seconds: number) => new Date(now.getTime() + seconds * 1000);
      const set = (seconds?: number) =>
        setLog({ reps: 5, loadKg: 100, ...(seconds === undefined ? {} : { at: at(seconds) }) });

      // The exercise was added at 09:00 and its first set done a minute later.
      const log = await app.loggingService.startDay('a', squat, set(60), now, at(60));
      expect(isSubmitted(log)).toBe(true);
      expect(log).toMatchObject({
        startedAt: now,
        completedAt: at(60),
        durationSeconds: 60,
        sharedWith: [crate.id],
      });
      expect(log.entries).toEqual([{ ...squats(5, 100), at: now, sets: [set(60)] }]);
      // Nothing was started, and nothing is left to finish.
      expect(await app.loggingService.currentLog('a')).toBeNull();
      expect((await app.logs.getShared(crate.id, log.id))!.entries).toEqual(log.entries);

      // Each set after it counts the time since the last.
      const second = await app.loggingService.logSet(log.id, squat, set(240), at(240));
      expect(second.durationSeconds).toBe(240);
      // A new exercise is timed from when it was added; the rest before it counts too.
      const third = await app.loggingService.logSet(
        log.id,
        loggableFromEntry(run(5)),
        { ...run(5).sets[0], at: at(2000) },
        at(2000),
        undefined,
        at(300),
      );
      expect(third.entries[1].at).toEqual(at(300));
      expect(third.durationSeconds).toBe(2000);
      expect(third.startedAt).toEqual(now);
      expect((await app.logs.getShared(crate.id, log.id))!.durationSeconds).toBe(2000);

      // A set with no time, or one put back where it was, isn't time spent.
      const untimed = await app.loggingService.logSet(log.id, squat, set(), at(2100));
      const putBack = await app.loggingService.logSet(log.id, squat, set(2200), at(2200), 0);
      expect([untimed.durationSeconds, putBack.durationSeconds]).toEqual([2000, 2000]);
      expect(putBack.entries[0].sets[0]).toEqual(set(2200));
      // Over an hour since the last thing logged is a break. After one, an
      // exercise counts from when it was added.
      const later = 2200 + 2 * 3600;
      const afterBreak = await app.loggingService.logSet(log.id, squat, set(later), at(later));
      expect(afterBreak.durationSeconds).toBe(2000);
      const plank = loggableFromEntry(
        exerciseLogEntry({
          exerciseId: 'bw-plank',
          exerciseName: 'Plank',
          track: 'time',
          sets: [],
        }),
      );
      const again = await app.loggingService.logSet(
        log.id,
        plank,
        setLog({ seconds: 60, at: at(later + 7300) }),
        at(later + 7300),
        undefined,
        at(later + 7200),
      );
      expect(again.durationSeconds).toBe(2100);

      // Not from the future, and not what nobody could do.
      await expect(
        app.loggingService.startDay('b', squat, set(), at(60), now),
      ).rejects.toBeInstanceOf(DomainError);
      await expect(
        app.loggingService.startDay('b', squat, setLog({ reps: 5000, loadKg: 100 }), now, now),
      ).rejects.toBeInstanceOf(DomainError);
      expect(await app.logs.forPeach('b')).toEqual([]);
    });

    it('an exercise’s time is corrected, and it takes its place on the timeline', async () => {
      const crate = await crateWithMembers(['a', 'b']);
      const squat = loggableFromEntry(squats(5, 100));
      const log = await app.loggingService.startDay('a', squat, squats(5, 100).sets[0], now, now);
      await app.loggingService.logSet(
        log.id,
        loggableFromEntry(run(5)),
        run(5).sets[0],
        utc(10, 10, 10),
        undefined,
        utc(10, 10, 10),
      );

      // The run was first thing, in fact.
      const moved = await app.loggingService.setExerciseTime(
        log.id,
        'bw-run',
        utc(10, 10, 8),
        utc(10, 10, 11),
      );
      expect(moved.entries.map((e) => [e.exerciseId, e.at])).toEqual([
        ['bw-run', utc(10, 10, 8)],
        ['bb-back-squat', now],
      ]);
      expect(moved.startedAt).toEqual(utc(10, 10, 8));
      expect(moved.entries[0].sets).toEqual(run(5).sets);
      const copy = (await app.logs.getShared(crate.id, log.id))!;
      expect(copy.entries.map((e) => e.exerciseId)).toEqual(['bw-run', 'bb-back-squat']);

      // Not into the future, and only what's in the log.
      await expect(
        app.loggingService.setExerciseTime(log.id, 'bw-run', utc(10, 10, 12), utc(10, 10, 11)),
      ).rejects.toBeInstanceOf(DomainError);
      await expect(
        app.loggingService.setExerciseTime(log.id, 'kb-swing', utc(10, 10, 8), utc(10, 10, 11)),
      ).rejects.toBeInstanceOf(DomainError);
    });

    it('settles workouts left unfinished: shared as they stand, or dropped when empty', async () => {
      const crate = await crateWithMembers(['a', 'b']);
      expect(await app.loggingService.settleDrafts('a', now)).toBe(0);

      // Ten minutes in on Friday, one set done, and never finished.
      const draft = await app.loggingService.startLog('a', utc(10, 9, 7));
      await app.loggingService.logSet(
        draft.id,
        loggableFromEntry(run(5)),
        run(5).sets[0],
        new Date(utc(10, 9, 7).getTime() + 600_000),
      );
      await app.loggingService.addExercise(draft.id, loggableFromEntry(squats(5, 100)));
      expect(await app.loggingService.settleDrafts('a', now)).toBe(1);
      const settled = (await app.logs.getById(draft.id))!;
      expect(isSubmitted(settled)).toBe(true);
      expect(settled.sharedWith).toEqual([crate.id]);
      // The exercise nothing was logged for doesn't come along.
      expect(settled.entries.map((e) => e.exerciseId)).toEqual(['bw-run']);
      // Its clock, left running, stopped with its last set: not a day later.
      expect(settled).toMatchObject({ startedAt: utc(10, 9, 7), durationSeconds: 600 });
      expect(await app.logs.getShared(crate.id, draft.id)).not.toBeNull();

      const empty = await app.loggingService.startLog('a', now);
      await app.loggingService.addExercise(empty.id, loggableFromEntry(run(5)));
      expect(await app.loggingService.settleDrafts('a', now)).toBe(0);
      expect(await app.logs.getById(empty.id)).toBeNull();
      expect(await app.loggingService.currentLog('a')).toBeNull();
    });

    it('deletes a workout with its Crate copies, and puts it back', async () => {
      const one = await crateWithMembers(['a', 'b'], 'One');
      const log = await logSession('a', utc(10, 9, 7), run(5));
      const week = () =>
        app.logs.sharedWith(one.id, utc(10, 5), utc(10, 12)).then((ls) => ls.map((l) => l.id));
      expect(await week()).toEqual([log.id]);
      await expect(app.loggingService.deleteLog(log.id, 'b')).rejects.toBeInstanceOf(DomainError);

      const deleted = await app.loggingService.deleteLog(log.id, 'a');
      expect(await app.logs.getById(log.id)).toBeNull();
      expect(await app.logs.getShared(one.id, log.id)).toBeNull();
      expect(await week()).toEqual([]);
      expect(await app.logs.forPeach('a')).toEqual([]);

      // Undo: shared again, but only with Crates the Peach is still in.
      const two = await crateWithMembers(['b', 'a'], 'Two');
      await app.crateService.leave(two.id, 'a');
      await app.loggingService.restoreLog({ ...deleted, sharedWith: [one.id, two.id] });
      expect(await week()).toEqual([log.id]);
      expect(await app.logs.getShared(two.id, log.id)).toBeNull();
      expect((await app.logs.getById(log.id))?.sharedWith).toEqual([one.id]);

      // A workout under way goes and comes back as it was.
      const draft = await app.loggingService.startLog('a', now);
      await app.loggingService.recordEntry(draft.id, run(3));
      const gone = await app.loggingService.deleteLog(draft.id, 'a');
      expect(await app.loggingService.currentLog('a')).toBeNull();
      await app.loggingService.restoreLog(gone);
      expect((await app.loggingService.currentLog('a'))?.entries).toEqual([run(3)]);
    });

    it('removing an exercise from a workout under way takes its sets', async () => {
      const draft = await app.loggingService.startLog('a', now);
      await app.loggingService.logSet(draft.id, loggableFromEntry(run(5)), run(5).sets[0], now);
      const removed = await app.loggingService.removeEntry(draft.id, 'bw-run');
      expect(removed.entries).toEqual([]);
      // With nothing done, there's nothing to finish.
      await expect(app.loggingService.submit(draft.id, now)).rejects.toBeInstanceOf(DomainError);
    });

    it('rejects implausible entries and empty logs', async () => {
      const log = await app.loggingService.startLog('a', now);
      await expect(app.loggingService.submit(log.id, now)).rejects.toBeInstanceOf(DomainError);
      await expect(app.loggingService.recordEntry(log.id, squats(5000, 20))).rejects.toBeInstanceOf(
        DomainError,
      );
      await app.loggingService.recordEntry(log.id, squats(5, 100));
      await app.loggingService.submit(log.id, now);
      await expect(app.loggingService.submit(log.id, now)).rejects.toBeInstanceOf(DomainError);
    });

    it('submitted workouts stay editable, and the shared copies follow', async () => {
      const crate = await crateWithMembers(['a', 'b']);
      const log = await logSession('a', utc(10, 9, 7), run(5));
      await app.loggingService.recordEntry(log.id, squats(10, 60));
      const edited = await app.loggingService.editDetails(
        log.id,
        { startedAt: utc(10, 8, 6), durationSeconds: 2700, notes: ' hills ' },
        now,
      );
      expect(edited).toMatchObject({ durationSeconds: 2700, notes: 'hills', status: 'submitted' });
      const copy = (await app.logs.getShared(crate.id, log.id))!;
      expect(copy.entries.map((e) => e.exerciseId)).toEqual(['bw-run', 'bb-back-squat']);
      expect(copy.startedAt).toEqual(utc(10, 8, 6));
      expect(copy.durationSeconds).toBe(2700);

      await expect(
        app.loggingService.editDetails(
          log.id,
          { startedAt: utc(10, 11), durationSeconds: 60, notes: '' },
          now,
        ),
      ).rejects.toBeInstanceOf(DomainError);
      await expect(
        app.loggingService.editDetails(
          log.id,
          { startedAt: utc(10, 8), durationSeconds: 11 * 3600, notes: '' },
          now,
        ),
      ).rejects.toBeInstanceOf(DomainError);
      await app.loggingService.removeEntry(log.id, 'bw-run');
      await expect(app.loggingService.removeEntry(log.id, 'bb-back-squat')).rejects.toBeInstanceOf(
        DomainError,
      );
    });
  });

  describe(`${backend} VotingService`, () => {
    it('tallies active members’ ballots into the next season’s rules', async () => {
      const crate = await crateWithMembers(['a', 'b', 'c']);
      expect(await app.votingService.currentRules(crate.id)).toEqual(DEFAULT_RULES);

      await app.votingService.castBallot(crate.id, 'a', rules({ runWalk: 100 }), now);
      await app.votingService.castBallot(crate.id, 'b', rules({ reps: 100 }), now);
      const tally = await app.votingService.currentRules(crate.id);
      expect(tally).toEqual({ weights: categoryWeights({ runWalk: 50, reps: 50 }) });

      // Changing a vote replaces it.
      await app.votingService.castBallot(crate.id, 'b', rules({ runWalk: 100 }), now);
      expect((await app.votingService.currentRules(crate.id)).weights.runWalk).toBe(100);

      // A member who leaves stops counting.
      await app.votingService.castBallot(crate.id, 'c', rules({ ride: 100 }), now);
      await app.crateService.leave(crate.id, 'c');
      expect(await app.votingService.ballotsOf(crate.id)).toHaveLength(2);
      expect((await app.votingService.currentRules(crate.id)).weights.ride).toBe(0);
    });

    it('only members vote, and only with a full budget', async () => {
      const crate = await crateWithMembers(['a']);
      await expect(
        app.votingService.castBallot(crate.id, 'b', DEFAULT_RULES, now),
      ).rejects.toBeInstanceOf(DomainError);
      await expect(
        app.votingService.castBallot(
          crate.id,
          'a',
          { ...DEFAULT_RULES, weights: { ...DEFAULT_RULES.weights, reps: 99 } },
          now,
        ),
      ).rejects.toBeInstanceOf(DomainError);
    });
  });

  describe(`${backend} Matchup scores`, () => {
    it('a week is worth the workouts logged in it, nothing more', async () => {
      const crate = await crateWithMembers(['a', 'b']);
      await app.votingService.castBallot(crate.id, 'a', rules({ runWalk: 50, reps: 50 }), now);
      const s = await app.seasonService.createSeason({
        crate,
        name: 'S',
        startWeek: localDate(2026, 10, 12),
        weeks: 2,
        now,
      });
      const [week1] = await app.seasons.roundsOf(s.id);
      // a runs 16 km, b 10: 5 km is a par, worth 50 points.
      await logSession('a', utc(10, 13, 7), run(16));
      await logSession('b', utc(10, 14, 7), run(10));
      await app.seasonService.syncSeason(s.id, utc(10, 19, 7));
      const [m] = await app.seasons.matchupsInRound(week1.id);
      const board = (await app.seasonService.board(m.id))!;
      const side = (id: string) => (board.home.peachId === id ? board.home : board.away!);
      expect(side('a').score.total).toBe(160);
      expect(side('b').score.total).toBe(100);
      const result = (await app.seasons.getMatchup(m.id))!.result!;
      expect(m.homePeachId === 'a' ? result.homePoints : result.awayPoints).toBe(160);
      expect(winnerId((await app.seasons.getMatchup(m.id))!)).toBe('a');
    });
  });

  describe(`${backend} Disputes`, () => {
    it('a majority of the Crate strikes a metric, and it stops scoring there', async () => {
      const crate = await crateWithMembers(['a', 'b', 'c']);
      await app.votingService.castBallot(crate.id, 'a', rules({ runWalk: 50, reps: 50 }), now);
      const season = await app.seasonService.createSeason({
        crate,
        name: 'S',
        startWeek: localDate(2026, 10, 5),
        weeks: 1,
        now,
      });
      await app.seasonService.syncSeason(season.id, now);
      const log = await logSession('b', utc(10, 9, 7), run(40), squats(10, 50));
      const open = (peachId: string, target = 'bw-run') =>
        app.disputeService.open({ crateId: crate.id, logId: log.id, target, peachId, now });

      await expect(open('b')).rejects.toBeInstanceOf(DomainError);
      await expect(open('z')).rejects.toBeInstanceOf(DomainError);
      await expect(open('a', 'nope')).rejects.toBeInstanceOf(DomainError);
      const dispute = await open('a');
      // Opening again is the same dispute.
      expect((await open('c')).id).toBe(dispute.id);
      let [view] = await app.disputeService.views(crate.id, [log]);
      expect(view).toMatchObject({ outcome: 'open', strike: 1, keep: 1, needed: 2 });
      expect(
        (await app.disputeService.awaitingVote(crate.id, 'c', now)).map((v) => v.dispute.id),
      ).toEqual([dispute.id]);
      expect(await app.disputeService.awaitingVote(crate.id, 'b', now)).toEqual([]);

      await expect(
        app.disputeService.vote({
          crateId: crate.id,
          disputeId: dispute.id,
          peachId: 'b',
          vote: 'strike',
        }),
      ).rejects.toBeInstanceOf(DomainError);
      await app.disputeService.vote({
        crateId: crate.id,
        disputeId: dispute.id,
        peachId: 'c',
        vote: 'strike',
      });
      [view] = await app.disputeService.views(crate.id, [log]);
      expect(view.outcome).toBe('struck');
      await expect(
        app.disputeService.vote({
          crateId: crate.id,
          disputeId: dispute.id,
          peachId: 'c',
          vote: 'keep',
        }),
      ).rejects.toBeInstanceOf(DomainError);

      // The run no longer scores; the squats and the session time do.
      const m = (await app.seasons.matchupsOf(season.id)).find((x) => involves(x, 'b'))!;
      const side = async () => {
        const board = (await app.seasonService.board(m.id))!;
        return [board.home, board.away].find((s) => s?.peachId === 'b')!;
      };
      expect((await side()).logs[0].entries.map((e) => e.exerciseId)).toEqual(['bb-back-squat']);
      expect((await side()).score.total).toBeCloseTo(3.33, 2);

      // Correcting the run ends the dispute: 4 km counts again.
      const corrected = await app.loggingService.recordEntry(log.id, run(4));
      [view] = await app.disputeService.views(crate.id, [corrected]);
      expect(view.applies).toBe(false);
      expect((await side()).score.total).toBeCloseTo(43.33, 2);

      // Once the week is over, its scores are final.
      await app.seasonService.syncSeason(season.id, utc(10, 13));
      await expect(
        app.disputeService.open({
          crateId: crate.id,
          logId: log.id,
          target: SESSION_TIME,
          peachId: 'a',
          now: utc(10, 13),
        }),
      ).rejects.toBeInstanceOf(DomainError);
    });
  });

  describe(`${backend} Season lifecycle`, () => {
    it('create -> sync -> log -> close -> standings', async () => {
      const crate = await crateWithMembers(['a', 'b', 'c']);
      await app.votingService.castBallot(
        crate.id,
        'a',
        rules({ runWalk: 50, weightMoved: 50 }),
        now,
      );
      const season = await app.seasonService.createSeason({
        crate,
        name: 'S1',
        startWeek: localDate(2026, 10, 5),
        weeks: 3,
        now,
      });
      expect(season.status).toBe('scheduled');
      expect(season.participantIds).toEqual(['a', 'b', 'c']);
      // The vote is frozen into the season.
      expect(season.rules).toEqual(rules({ runWalk: 50, weightMoved: 50 }));
      await app.votingService.castBallot(crate.id, 'a', rules({ ride: 100 }), now);
      expect((await app.seasons.getById(season.id))!.rules.weights.runWalk).toBe(50);

      const rounds = await app.seasons.roundsOf(season.id);
      expect(rounds.map((r) => r.weekStart)).toEqual(['2026-10-05', '2026-10-12', '2026-10-19']);

      // Saturday of week one: it is open, the rest are not.
      await app.seasonService.syncSeason(season.id, now);
      const statuses = async () => (await app.seasons.roundsOf(season.id)).map((r) => r.status);
      expect(await statuses()).toEqual(['open', 'scheduled', 'scheduled']);
      expect((await app.seasons.getById(season.id))?.status).toBe('active');
      const matchups = await app.seasons.matchupsInRound(rounds[0].id);
      expect(matchups).toHaveLength(2);
      expect(matchups.every((m) => m.status === 'inProgress')).toBe(true);

      const real = matchups.find((m) => !isBye(m))!;
      const home = real.homePeachId;
      const away = real.awayPeachId!;
      // Home runs twice; away squats once; a log from before the week and
      // an unsubmitted one don't count.
      await logSession(home, utc(10, 6, 7), run(5));
      await logSession(home, utc(10, 8, 7), run(5));
      await logSession(away, utc(10, 9, 18), squats(20, 100));
      await logSession(away, utc(10, 4, 18), squats(200, 100));
      const draft = await app.loggingService.startLog(away, utc(10, 9));
      await app.loggingService.recordEntry(draft.id, squats(100, 100));

      const board = (await app.seasonService.board(real.id))!;
      expect(board.home.logs).toHaveLength(2);
      // 10 km = two pars at 50 points; no active minutes weight.
      expect(board.home.score.total).toBe(100);
      // 2,000 kg = 0.4 par at 50 points.
      expect(board.away!.score.total).toBe(20);
      expect(board.window.endsAt).toEqual(utc(10, 12));

      // Monday 03:00 is within the 6 h grace: still open.
      await app.seasonService.syncSeason(season.id, utc(10, 12, 3));
      expect(await statuses()).toEqual(['open', 'open', 'scheduled']);
      // A late Sunday-night session submitted now still counts for week one.
      await logSession(away, utc(10, 11, 23), squats(100, 100));
      await app.seasonService.syncSeason(season.id, utc(10, 12, 7));
      expect(await statuses()).toEqual(['closed', 'open', 'scheduled']);

      const resolved = (await app.seasons.getMatchup(real.id))!;
      expect(resolved.status).toBe('complete');
      expect(resolved.result).toEqual({ homePoints: 100, awayPoints: 120 });
      expect(winnerId(resolved)).toBe(away);

      const standings = await app.seasonService.standings(season.id);
      expect(standings[0].peachId).toBe(away);
      expect(standings[0].wins).toBe(1);
      expect(standings.find((s) => s.peachId === home)?.losses).toBe(1);
      const byeHolder = matchups.find(isBye)!.homePeachId;
      expect(standings.find((s) => s.peachId === byeHolder)?.byes).toBe(1);

      // Closing is final: a week-one log submitted after close changes nothing.
      await logSession(home, utc(10, 11, 12), run(20));
      await app.seasonService.syncSeason(season.id, utc(10, 12, 8));
      expect((await app.seasons.getMatchup(real.id))!.result).toEqual(resolved.result);

      // The last week closing completes the season.
      await app.seasonService.syncSeason(season.id, utc(10, 27));
      expect(await statuses()).toEqual(['closed', 'closed', 'closed']);
      expect((await app.seasons.getById(season.id))?.status).toBe('complete');
    });

    describe('updateSeason', () => {
      async function scheduled(weeks = 4) {
        const crate = await crateWithMembers(['a', 'b', 'c']);
        const season = await app.seasonService.createSeason({
          crate,
          name: 'S',
          startWeek: localDate(2026, 10, 12),
          weeks,
          now,
        });
        const change = (args: Partial<typeof season>, at = now, peachId = 'a') =>
          app.seasonService.updateSeason({
            seasonId: season.id,
            peachId,
            name: 'S',
            startWeek: season.startWeek,
            weeks,
            now: at,
            ...args,
          });
        /** Each week's start and who plays whom. */
        const schedule = async () => {
          const matchups = await app.seasons.matchupsOf(season.id);
          return (await app.seasons.roundsOf(season.id)).map((r) => ({
            id: r.id,
            weekStart: r.weekStart,
            pairs: matchups
              .filter((m) => m.roundId === r.id)
              .map((m) => `${m.homePeachId}-${m.awayPeachId}`)
              .sort(),
          }));
        };
        return { season, change, schedule };
      }

      it('is for managers', async () => {
        const { change } = await scheduled();
        await expect(change({ name: 'Mine' }, now, 'b')).rejects.toBeInstanceOf(DomainError);
      });

      it('renames without touching the schedule; a blank name changes nothing', async () => {
        const { season, change, schedule } = await scheduled();
        const before = await schedule();
        await change({ name: ' Block 2 ' });
        expect((await app.seasons.getById(season.id))?.name).toBe('Block 2');
        await change({ name: ' ' });
        expect((await app.seasons.getById(season.id))?.name).toBe('Block 2');
        expect(await schedule()).toEqual(before);
      });

      it('gets shorter and longer, keeping the weeks it has', async () => {
        const { change, schedule } = await scheduled(4);
        const before = await schedule();
        await change({ weeks: 2 });
        expect(await schedule()).toEqual(before.slice(0, 2));
        await change({ weeks: 5 });
        const after = await schedule();
        expect(after.slice(0, 2)).toEqual(before.slice(0, 2));
        expect(after.map((r) => r.weekStart)).toEqual([
          '2026-10-12',
          '2026-10-19',
          '2026-10-26',
          '2026-11-02',
          '2026-11-09',
        ]);
        // The same pairings the longer Season would have had from the start.
        expect(after.slice(2, 4).map((r) => r.pairs)).toEqual(
          before.slice(2, 4).map((r) => r.pairs),
        );
        await expect(change({ weeks: 13 })).rejects.toBeInstanceOf(DomainError);
        await expect(change({ weeks: 0 })).rejects.toBeInstanceOf(DomainError);
      });

      it('moves until it starts', async () => {
        const { season, change, schedule } = await scheduled(2);
        const before = await schedule();
        await change({ startWeek: localDate(2026, 10, 19) });
        const moved = await schedule();
        expect(moved.map((r) => r.weekStart)).toEqual(['2026-10-19', '2026-10-26']);
        expect(moved.map((r) => r.pairs)).toEqual(before.map((r) => r.pairs));
        await expect(change({ startWeek: localDate(2026, 10, 20) })).rejects.toBeInstanceOf(
          DomainError,
        );
        // Started, even if no device has opened the week yet.
        await expect(
          change({ startWeek: localDate(2026, 10, 26) }, utc(10, 20)),
        ).rejects.toBeInstanceOf(DomainError);
        expect((await app.seasons.getById(season.id))?.startWeek).toBe('2026-10-19');
      });

      it('never drops a week that has started, and ends once none are left to play', async () => {
        const { season, change } = await scheduled(4);
        // Week 1 closed, week 2 open.
        await app.seasonService.syncSeason(season.id, utc(10, 21));
        await expect(change({ weeks: 1 }, utc(10, 21))).rejects.toBeInstanceOf(DomainError);
        expect((await change({ weeks: 3 }, utc(10, 21))).status).toBe('active');
        // Closed early by its manager: cutting the rest ends the Season.
        const rounds = await app.seasons.roundsOf(season.id);
        await app.seasonService.closeRound(rounds[1].id);
        expect((await change({ weeks: 2 }, utc(10, 21))).status).toBe('complete');
        // Over: only its name changes.
        await expect(change({ weeks: 5 }, utc(10, 21))).rejects.toBeInstanceOf(DomainError);
        expect((await change({ weeks: 2, name: 'Done' }, utc(10, 21))).name).toBe('Done');
      });
    });

    describe('deleteSeason and resetSeason', () => {
      /** A Season a week in: b won week 1. */
      async function played() {
        const crate = await crateWithMembers(['a', 'b']);
        const season = await app.seasonService.createSeason({
          crate,
          name: 'S',
          startWeek: localDate(2026, 10, 5),
          weeks: 3,
          now,
        });
        const log = await logSession('b', utc(10, 9, 8), run(5));
        await app.seasonService.syncSeason(season.id, utc(10, 13));
        const wins = async (id: string) =>
          (await app.seasonService.standings(id)).map((s) => s.wins).sort();
        expect(await wins(season.id)).toEqual([0, 1]);
        return { crate, season, log, wins };
      }

      it('the owner deletes a Season; workouts stay, and another can start', async () => {
        const { crate, season, log } = await played();
        await expect(app.seasonService.deleteSeason(season.id, 'b')).rejects.toBeInstanceOf(
          DomainError,
        );
        await app.seasonService.deleteSeason(season.id, 'a');
        expect(await app.seasons.forCrate(crate.id)).toEqual([]);
        expect(await app.seasons.roundsOf(season.id)).toEqual([]);
        expect(await app.seasons.matchupsFor('a')).toEqual([]);
        expect(await app.logs.getShared(crate.id, log.id)).not.toBeNull();
        const next = await app.seasonService.createSeason({
          crate,
          name: 'Next',
          startWeek: localDate(2026, 10, 19),
          weeks: 1,
          now: utc(10, 13),
        });
        expect(next.status).toBe('scheduled');
      });

      it('the owner starts a Season over, with who is here and the vote now', async () => {
        const { crate, season, wins } = await played();
        await app.crateService.joinByInviteCode(crate.inviteCode, 'c', now);
        await app.votingService.castBallot(crate.id, 'a', rules({ ride: 100 }), now);
        const args = {
          seasonId: season.id,
          peachId: 'a',
          name: 'S',
          startWeek: localDate(2026, 10, 12),
          weeks: 2,
          now: utc(10, 13),
        };
        await expect(
          app.seasonService.resetSeason({ ...args, peachId: 'b' }),
        ).rejects.toBeInstanceOf(DomainError);
        // Refused before anything is lost.
        await expect(app.seasonService.resetSeason({ ...args, weeks: 0 })).rejects.toBeInstanceOf(
          DomainError,
        );
        expect(await wins(season.id)).toEqual([0, 1]);

        const fresh = await app.seasonService.resetSeason(args);
        expect((await app.seasons.forCrate(crate.id)).map((s) => s.id)).toEqual([fresh.id]);
        expect(await app.seasons.roundsOf(season.id)).toEqual([]);
        expect(fresh.participantIds).toEqual(['a', 'b', 'c']);
        expect(fresh.rules.weights).toEqual(categoryWeights({ ride: 100 }));
        expect(await wins(fresh.id)).toEqual([0, 0, 0]);
        await app.seasonService.syncSeason(fresh.id, utc(10, 13));
        expect((await app.seasons.roundsOf(fresh.id)).map((r) => r.status)).toEqual([
          'open',
          'scheduled',
        ]);
      });
    });

    it('one workout scores in every crate, each with its own rules', async () => {
      const runners = await crateWithMembers(['a', 'b'], 'Runners');
      const lifters = await crateWithMembers(['a', 'b'], 'Lifters');
      await app.votingService.castBallot(runners.id, 'a', rules({ runWalk: 100 }), now);
      await app.votingService.castBallot(lifters.id, 'a', rules({ reps: 100 }), now);
      const seasonOf = (crate: Crate) =>
        app.seasonService.createSeason({
          crate,
          name: crate.name,
          startWeek: localDate(2026, 10, 5),
          weeks: 1,
          now,
        });
      const [r, l] = [await seasonOf(runners), await seasonOf(lifters)];
      await logSession('a', utc(10, 6), run(5));
      await logSession('b', utc(10, 6), squats(150, 20));
      await app.seasonService.syncPeach('a', utc(10, 13));

      const result = async (seasonId: string) => {
        const [m] = await app.seasons.matchupsOf(seasonId);
        return m.homePeachId === 'a'
          ? m.result
          : { homePoints: m.result!.awayPoints, awayPoints: m.result!.homePoints };
      };
      // The same two logs: a wins the runners' crate, b the lifters'.
      expect(await result(r.id)).toEqual({ homePoints: 100, awayPoints: 0 });
      expect(await result(l.id)).toEqual({ homePoints: 0, awayPoints: 100 });
    });

    it('validates the season shape', async () => {
      const crate = await crateWithMembers(['a']);
      const create = (startWeek: string, weeks: number) =>
        app.seasonService.createSeason({
          crate,
          name: 'x',
          startWeek: startWeek as ReturnType<typeof localDate>,
          weeks,
          now,
        });
      await expect(create('2026-10-06', 2)).rejects.toBeInstanceOf(DomainError);
      await expect(create('2026-10-05', 0)).rejects.toBeInstanceOf(DomainError);
      await expect(create('2026-10-05', 13)).rejects.toBeInstanceOf(DomainError);
      await create('2026-10-05', 2);
      // One season at a time.
      await expect(create('2026-11-02', 2)).rejects.toBeInstanceOf(DomainError);
    });

    it('a week nobody logged in closes with zero points', async () => {
      const crate = await crateWithMembers(['a', 'b']);
      const season = await app.seasonService.createSeason({
        crate,
        name: 'S',
        startWeek: localDate(2026, 9, 28),
        weeks: 2,
        now,
      });
      await app.seasonService.syncSeason(season.id, now);
      const statuses = async () => (await app.seasons.roundsOf(season.id)).map((r) => r.status);
      expect(await statuses()).toEqual(['closed', 'open']);
      const [closedRound] = await app.seasons.roundsOf(season.id);
      const [m] = await app.seasons.matchupsInRound(closedRound.id);
      expect(m.status).toBe('complete');
      expect(m.result).toEqual({ homePoints: 0, awayPoints: 0 });
      // Idempotent, and syncPeach reaches it through the membership.
      await app.seasonService.syncPeach('b', now);
      expect(await statuses()).toEqual(['closed', 'open']);
    });
  });

  describe(`${backend} Bots`, () => {
    const addBot = (crateId: string, peachId = 'a', level: BotLevel = 'steady') =>
      app.crateService.addBot({ crateId, peachId, level, style: 'allRounder', now });

    it('owners add bots, named in turn; members cannot; there is a limit', async () => {
      const crate = await crateWithMembers(['a', 'b']);
      const first = await addBot(crate.id);
      expect(first).toEqual(
        expect.objectContaining({ id: botId(crate.id, 1), name: 'Sprocket', removedAt: null }),
      );
      const second = await app.crateService.addBot({
        crateId: crate.id,
        peachId: 'a',
        level: 'strong',
        style: 'runner',
        name: '  Robo   Rita ',
        now,
      });
      expect(second.name).toBe('Robo Rita');
      await expect(addBot(crate.id, 'b')).rejects.toThrow(DomainError);
      await expect(
        app.crateService.addBot({
          crateId: crate.id,
          peachId: 'a',
          level: 'easy',
          style: 'lifter',
          name: 'sprocket',
          now,
        }),
      ).rejects.toThrow('already a bot called');
      for (let i = 2; i < MAX_BOTS; i++) await addBot(crate.id);
      await expect(addBot(crate.id)).rejects.toThrow(`up to ${MAX_BOTS} bots`);

      const stored = (await app.crates.getById(crate.id))!;
      expect(stored.bots).toHaveLength(MAX_BOTS);
      expect(new Set(stored.bots.map((b) => b.name)).size).toBe(MAX_BOTS);
      // Bots aren't members: they don't vote or count towards majorities.
      expect(await app.crateService.activeMembers(crate.id)).toHaveLength(2);
      // Their profiles read like anyone's.
      expect((await app.peaches.getById(first.id))?.displayName).toBe('Sprocket');
      const profiles = await app.peaches.getByIds(['a', first.id, second.id]);
      expect(profiles.map((p) => p.displayName).sort()).toEqual(['Robo Rita', 'Sprocket', 'a']);
    });

    it('removing a bot frees its name and place; Undo puts it back', async () => {
      const crate = await crateWithMembers(['a']);
      const bot = await addBot(crate.id);
      await expect(app.crateService.removeBot(crate.id, 'b', bot.id, now)).rejects.toThrow(
        DomainError,
      );
      const removed = await app.crateService.removeBot(crate.id, 'a', bot.id, now);
      expect(removed.removedAt).toEqual(now);
      expect((await addBot(crate.id)).name).toBe('Sprocket');
      await expect(app.crateService.restoreBot(crate.id, 'a', bot.id)).resolves.toEqual(
        expect.objectContaining({ removedAt: null }),
      );
      const stored = (await app.crates.getById(crate.id))!;
      expect(stored.bots.map((b) => b.id)).toEqual([botId(crate.id, 1), botId(crate.id, 2)]);
    });

    it('play a Season: logging through the week, scored at the close', async () => {
      const crate = await crateWithMembers(['a']);
      const bot = await addBot(crate.id, 'a', 'strong');
      const season = await app.seasonService.createSeason({
        crate,
        name: 'Me v the machine',
        startWeek: localDate(2026, 10, 12),
        weeks: 2,
        now,
      });
      expect(season.participantIds).toEqual(['a', bot.id].sort());
      const [week1] = await app.seasons.roundsOf(season.id);
      const matchup = (await app.seasons.matchupsInRound(week1.id))[0];
      expect(matchup.awayPeachId === bot.id || matchup.homePeachId === bot.id).toBe(true);

      // Nothing done before the week; then its workouts arrive as they finish.
      await app.seasonService.syncSeason(season.id, utc(10, 12, 1));
      clockNow = utc(10, 12, 1);
      const side = async () => {
        const board = (await app.seasonService.board(matchup.id))!;
        return board.home.peachId === bot.id ? board.home : board.away!;
      };
      expect((await side()).logs).toEqual([]);
      clockNow = utc(10, 15, 12);
      const midweek = (await side()).logs.length;
      clockNow = utc(10, 19, 0);
      const week = await side();
      expect(week.logs.length).toBeGreaterThanOrEqual(midweek);
      expect(week.logs.length).toBeGreaterThan(0);
      expect(week.logs.every((l) => l.peachId === bot.id && l.sharedWith[0] === crate.id)).toBe(
        true,
      );

      // They're in the Crate's activity and exercises, and open on their own.
      // (It trained the Saturday it was added, too.)
      const recent = await app.logs.recentlySharedWith(crate.id, 20);
      const thisWeek = recent.filter((l) => l.peachId === bot.id && l.startedAt >= utc(10, 12));
      expect(thisWeek).toEqual(week.logs);
      expect(recent.every((l) => l.startedAt >= now)).toBe(true);
      const exercises = await app.logs.exercisesSharedWith(crate.id);
      expect(exercises.some((e) => e.peachId === bot.id)).toBe(true);
      const opened = await app.logs.getShared(crate.id, week.logs[0].id);
      expect(opened).toEqual(week.logs[0]);
      // A bot's numbers can't be disputed.
      await expect(
        app.disputeService.open({
          crateId: crate.id,
          logId: week.logs[0].id,
          target: SESSION_TIME,
          peachId: 'a',
          now: clockNow,
        }),
      ).rejects.toThrow('can’t be disputed');

      // The close scores the bot's week like anyone's.
      await logSession('a', utc(10, 13, 7), run(5));
      await app.seasonService.syncSeason(season.id, utc(10, 19, 7));
      const closed = (await app.seasons.getMatchup(matchup.id))!;
      const botHome = closed.homePeachId === bot.id;
      const { homePoints, awayPoints } = closed.result!;
      expect(botHome ? homePoints : awayPoints).toBe(week.score.total);
      expect(winnerId(closed)).toBe(
        (botHome ? homePoints > awayPoints : awayPoints > homePoints) ? bot.id : 'a',
      );
    });

    it('bots added later wait for the next Season; removed ones stop training', async () => {
      const crate = await crateWithMembers(['a', 'b']);
      const season = await app.seasonService.createSeason({
        crate,
        name: 'S1',
        startWeek: localDate(2026, 10, 12),
        weeks: 1,
        now,
      });
      const late = await addBot(crate.id);
      expect((await app.seasons.getById(season.id))!.participantIds).toEqual(['a', 'b']);

      // It still trains and shares with the Crate.
      clockNow = utc(10, 26);
      const from = utc(10, 12);
      const done = await app.logs.sharedWith(crate.id, from, clockNow);
      expect(done.some((l) => l.peachId === late.id)).toBe(true);
      await app.crateService.removeBot(crate.id, 'a', late.id, utc(10, 19));
      const after = await app.logs.sharedWith(crate.id, from, clockNow);
      const theirs = after.filter((l) => l.peachId === late.id);
      expect(theirs.length).toBeGreaterThan(0);
      expect(theirs.every((l) => l.startedAt < utc(10, 19))).toBe(true);
    });
  });

  describe(`${backend} DemoSeeder`, () => {
    it('seeds a playable mid-season state', async () => {
      const demo = await create(() => now);
      await new DemoSeeder(demo).seed(now);
      expect(await demo.peaches.getById('me')).not.toBeNull();
      const crates = await firstValueFrom(demo.crates.watchCratesFor('me'));
      expect(crates).toHaveLength(2);
      const warriors = crates.find((c) => c.name === 'Weekend Warriors')!;
      const [season] = await demo.seasons.forCrate(warriors.id);
      expect(season.status).toBe('active');
      // The members' votes, not the defaults.
      expect(season.rules.weights).not.toEqual(DEFAULT_RULES.weights);
      const rounds = await demo.seasons.roundsOf(season.id);
      expect(rounds.map((r) => r.status)).toEqual([
        'closed',
        'closed',
        'open',
        'scheduled',
        'scheduled',
        'scheduled',
      ]);
      const standings = await demo.seasonService.standings(season.id);
      expect(standings.some((s) => played(s) > 0 && s.pointsFor > 0)).toBe(true);
      const mine: WorkoutLog[] = await demo.logs.forPeach('me');
      expect(mine.length).toBeGreaterThan(0);
      expect(mine.every((l) => l.sharedWith.length === 2)).toBe(true);
      // Everyone's exercises are shared with the Crate, Ada's made-up loop included.
      const shared = await demo.logs.exercisesSharedWith(warriors.id);
      expect(new Set(shared.map((e) => e.peachId)).size).toBe(5);
      expect(shared.some((e) => e.peachId === 'ada' && e.exercise.id.startsWith('custom-'))).toBe(
        true,
      );
    });
  });
}
