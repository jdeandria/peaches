/// <reference types="node" />
/**
 * Access-control tests for `firestore.rules`, against the Firestore
 * emulator. Run with `vitest.firestore.config.mts`; they skip when
 * FIRESTORE_EMULATOR_HOST is not set.
 *
 * Each test seeds its documents with open rules, then loads the real rules
 * and acts as particular signed-in Peaches (the emulator accepts mock auth
 * tokens), so what is checked is exactly what production enforces.
 */
import { readFileSync } from 'node:fs';
import { deleteApp, FirebaseApp, initializeApp } from 'firebase/app';
import {
  collection,
  connectFirestoreEmulator,
  deleteDoc,
  doc,
  Firestore,
  getDoc,
  getDocs,
  initializeFirestore,
  query,
  setDoc,
  terminate,
  updateDoc,
  where,
} from 'firebase/firestore';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { CrateService } from '../../application/crate-service';
import { SequentialIdGenerator } from '../../domain/core/ids';
import { sharedExercisesOf, sharedExerciseToJson } from '../../domain/models/crate-exercise';
import { routineFromJson, routineToJson } from '../../domain/models/routine';
import { categoryWeights, DEFAULT_RULES, rulesToJson } from '../../domain/models/scoring';
import { seasonFromJson } from '../../domain/models/season';
import { RoundRobinScheduler } from '../../domain/services/round-robin-scheduler';
import {
  exerciseLogEntry,
  setLog,
  workoutLog,
  workoutLogFromJson,
  workoutLogToJson,
} from '../../domain/models/workout-log';
import {
  COLLECTIONS,
  FirestoreCrateRepository,
  FirestoreRoutineRepository,
  FirestoreWeekPlanRepository,
  FirestoreSeasonRepository,
  FirestoreWorkoutLogRepository,
} from './firestore-repositories';

const PROJECT_ID = 'demo-peaches';
const EMULATOR_HOST = process.env['FIRESTORE_EMULATOR_HOST'];
const emulatorUrl = `http://${EMULATOR_HOST}`;
const RULES = readFileSync(new URL('../../../../firestore.rules', import.meta.url), 'utf8');
const OPEN_RULES = `rules_version = '2';
service cloud.firestore { match /{document=**} { allow read, write: if true; } }`;

const now = new Date('2026-10-12T09:00:00.000Z');

async function loadRules(content: string): Promise<void> {
  const res = await fetch(`${emulatorUrl}/emulator/v1/projects/${PROJECT_ID}:securityRules`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ rules: { files: [{ name: 'firestore.rules', content }] } }),
  });
  expect(res.ok).toBe(true);
}

describe.skipIf(!EMULATOR_HOST)('firestore.rules (emulator)', () => {
  const open: { app: FirebaseApp; db: Firestore }[] = [];
  let instance = 0;

  /** A client signed in as `uid`, or anonymous (signed out) when null. */
  function client(uid: string | null): Firestore {
    const [host, port] = (EMULATOR_HOST ?? '').split(':');
    const app = initializeApp({ projectId: PROJECT_ID, apiKey: 'fake' }, `rules-${++instance}`);
    const db = initializeFirestore(app, {});
    connectFirestoreEmulator(
      db,
      host || '127.0.0.1',
      Number(port),
      uid === null ? {} : { mockUserToken: { user_id: uid } },
    );
    open.push({ app, db });
    return db;
  }

  /** Writes documents with open rules, then switches to the real rules. */
  async function seed(write: (db: Firestore) => Promise<void>): Promise<void> {
    await loadRules(OPEN_RULES);
    await write(client(null));
    await loadRules(RULES);
  }

  beforeEach(async () => {
    const res = await fetch(
      `${emulatorUrl}/emulator/v1/projects/${PROJECT_ID}/databases/(default)/documents`,
      { method: 'DELETE' },
    );
    expect(res.ok).toBe(true);
    // A Crate with members a (owner) and b; c is not a member.
    await seed(async (db) => {
      await setDoc(doc(db, COLLECTIONS.crates, 'c1'), {
        id: 'c1',
        name: 'Crate',
        ownerPeachId: 'a',
        inviteCode: 'ABC123',
        createdAt: now.toISOString(),
      });
      for (const [peachId, role] of [
        ['a', 'owner'],
        ['b', 'member'],
      ]) {
        await setDoc(doc(db, COLLECTIONS.crates, 'c1', COLLECTIONS.memberships, peachId), {
          crateId: 'c1',
          peachId,
          role,
          status: 'active',
          joinedAt: now.toISOString(),
        });
      }
    });
  });

  afterEach(async () => {
    for (const { app, db } of open.splice(0)) {
      await terminate(db);
      await deleteApp(app);
    }
  });

  const submitted = (peachId: string, id = 'l1') =>
    workoutLogToJson(
      workoutLog({
        id,
        peachId,
        startedAt: now,
        completedAt: now,
        status: 'submitted',
        sharedWith: ['c1'],
        entries: [exerciseLogEntry({ exerciseId: 'bw-run', sets: [setLog({ meters: 5000 })] })],
      }),
    );
  const sharedRef = (db: Firestore, id = 'l1') =>
    doc(db, COLLECTIONS.crates, 'c1', COLLECTIONS.sharedLogs, id);

  it('the collection-group queries the app runs are allowed for signed-in Peaches', async () => {
    // Seasons, rounds and matchups are found across Crates by collection-group
    // queries, which only rules matching `{path=**}` can allow.
    await seed(async (db) => {
      await setDoc(doc(db, COLLECTIONS.seasons, 's1'), {
        id: 's1',
        crateId: 'c1',
        name: 'S',
        startWeek: '2026-10-12',
        weeks: 1,
        participantIds: ['a', 'b'],
        status: 'active',
        createdAt: now.toISOString(),
      });
      await setDoc(doc(db, COLLECTIONS.seasons, 's1', COLLECTIONS.rounds, 'r1'), {
        id: 'r1',
        seasonId: 's1',
        index: 0,
        weekStart: '2026-10-12',
        status: 'open',
      });
      await setDoc(doc(db, COLLECTIONS.seasons, 's1', COLLECTIONS.matchups, 'm1'), {
        id: 'm1',
        seasonId: 's1',
        roundId: 'r1',
        homePeachId: 'a',
        awayPeachId: 'b',
        peachIds: ['a', 'b'],
        weekStart: '2026-10-12',
        status: 'inProgress',
        result: null,
      });
    });
    const crates = new FirestoreCrateRepository(client('b'));
    expect((await crates.membershipsFor('b')).map((m) => m.crateId)).toEqual(['c1']);
    expect(await crates.membershipsFor('c')).toEqual([]);
    const seasons = new FirestoreSeasonRepository(client('b'));
    expect((await seasons.matchupsFor('b')).map((m) => m.id)).toEqual(['m1']);
    expect((await seasons.getMatchup('m1'))?.homePeachId).toBe('a');
    expect((await seasons.matchupsInRound('r1')).map((m) => m.id)).toEqual(['m1']);
    expect((await seasons.getRound('r1'))?.weekStart).toBe('2026-10-12');
    // The other queries a session starts with: Seasons by Crate (members
    // only) and the Peach's own logs.
    expect((await seasons.forCrate('c1')).map((x) => x.id)).toEqual(['s1']);
    await expect(new FirestoreSeasonRepository(client('c')).forCrate('c1')).rejects.toThrow();
    expect(await new FirestoreWorkoutLogRepository(client('b')).forPeach('b')).toEqual([]);
    // Signed out, nothing.
    await expect(new FirestoreCrateRepository(client(null)).membershipsFor('b')).rejects.toThrow();
  });

  it('a Peach creates a Crate and becomes its owner, but can’t make themselves owner of another', async () => {
    const service = new CrateService(
      new FirestoreCrateRepository(client('c')),
      new FirestoreSeasonRepository(client('c')),
      new SequentialIdGenerator('crate'),
    );
    const crate = await service.createCrate({ ownerPeachId: 'c', name: 'Mine', now });
    const mine = await getDoc(
      doc(client('c'), COLLECTIONS.crates, crate.id, COLLECTIONS.memberships, 'c'),
    );
    expect(mine.data()?.['role']).toBe('owner');
    // Not in someone else's Crate, as a newcomer or as a member.
    const owner = (peachId: string) => ({
      crateId: 'c1',
      peachId,
      role: 'owner',
      status: 'active',
      joinedAt: now.toISOString(),
    });
    await expect(
      setDoc(doc(client('c'), COLLECTIONS.crates, 'c1', COLLECTIONS.memberships, 'c'), owner('c')),
    ).rejects.toThrow();
    await expect(
      setDoc(doc(client('b'), COLLECTIONS.crates, 'c1', COLLECTIONS.memberships, 'b'), owner('b')),
    ).rejects.toThrow();
  });

  it('owners add and remove bots on the Crate; members can’t', async () => {
    const service = (uid: string) =>
      new CrateService(
        new FirestoreCrateRepository(client(uid)),
        new FirestoreSeasonRepository(client(uid)),
        new SequentialIdGenerator(uid),
      );
    const bot = await service('a').addBot({
      crateId: 'c1',
      peachId: 'a',
      level: 'steady',
      style: 'lifter',
      now,
    });
    const stored = await getDoc(doc(client('b'), COLLECTIONS.crates, 'c1'));
    expect(stored.data()?.['bots']).toEqual([
      expect.objectContaining({ id: bot.id, name: 'Sprocket', level: 'steady', removedAt: null }),
    ]);
    // A member can't, even by writing the document straight.
    await expect(
      service('b').addBot({ crateId: 'c1', peachId: 'a', level: 'easy', style: 'runner', now }),
    ).rejects.toThrow();
    await expect(
      updateDoc(doc(client('b'), COLLECTIONS.crates, 'c1'), { bots: [] }),
    ).rejects.toThrow();
    await service('a').removeBot('c1', 'a', bot.id, now);
    const removed = await getDoc(doc(client('a'), COLLECTIONS.crates, 'c1'));
    expect(removed.data()?.['bots'][0]['removedAt']).toBe(now.toISOString());
  });

  it('a Peach’s own logs, drafts included, are private', async () => {
    await seed((db) => setDoc(doc(db, COLLECTIONS.workoutLogs, 'l1'), submitted('b')));
    await expect(getDoc(doc(client('b'), COLLECTIONS.workoutLogs, 'l1'))).resolves.toBeTruthy();
    await expect(getDoc(doc(client('a'), COLLECTIONS.workoutLogs, 'l1'))).rejects.toThrow();
    const mine = await getDocs(
      query(collection(client('b'), COLLECTIONS.workoutLogs), where('peachId', '==', 'b')),
    );
    expect(mine.size).toBe(1);
    await expect(
      getDocs(query(collection(client('a'), COLLECTIONS.workoutLogs), where('peachId', '==', 'b'))),
    ).rejects.toThrow();
  });

  it('members share their own submitted logs with the Crate and read each other’s', async () => {
    // b shares a submitted log; a reads it; c (not a member) can't.
    await setDoc(sharedRef(client('b')), submitted('b'));
    expect((await getDoc(sharedRef(client('a')))).exists()).toBe(true);
    await expect(getDoc(sharedRef(client('c')))).rejects.toThrow();
    const week = await getDocs(
      query(
        collection(client('a'), COLLECTIONS.crates, 'c1', COLLECTIONS.sharedLogs),
        where('startedAt', '>=', now.toISOString()),
      ),
    );
    expect(week.size).toBe(1);

    // Only their Peach edits shared copies, and only they delete them.
    await setDoc(sharedRef(client('b')), { ...submitted('b'), notes: 'edited' });
    await expect(
      setDoc(sharedRef(client('a')), { ...submitted('b'), notes: 'hacked' }),
    ).rejects.toThrow();
    await expect(setDoc(sharedRef(client('a')), submitted('a'))).rejects.toThrow();
    // Others can't delete it (its Peach can: see below).
    await expect(deleteDoc(sharedRef(client('a')))).rejects.toThrow();
    // Nobody shares in someone else's name, a draft, or into a Crate they're not in.
    await expect(setDoc(sharedRef(client('a'), 'l2'), submitted('b', 'l2'))).rejects.toThrow();
    await expect(
      setDoc(sharedRef(client('b'), 'l3'), { ...submitted('b', 'l3'), status: 'inProgress' }),
    ).rejects.toThrow();
    await expect(setDoc(sharedRef(client('c'), 'l4'), submitted('c', 'l4'))).rejects.toThrow();
    // A session's plan stays private.
    const planned = submitted('b', 'l5');
    await expect(
      setDoc(sharedRef(client('b'), 'l5'), { ...planned, plan: planned['entries'] }),
    ).rejects.toThrow();
  });

  it('a Peach deletes their own workouts and their Crate copies, nobody else’s', async () => {
    await seed(async (db) => {
      await setDoc(doc(db, COLLECTIONS.workoutLogs, 'l1'), submitted('b'));
      await setDoc(sharedRef(db), submitted('b'));
    });
    await expect(deleteDoc(doc(client('a'), COLLECTIONS.workoutLogs, 'l1'))).rejects.toThrow();
    await expect(deleteDoc(sharedRef(client('a')))).rejects.toThrow();
    const repo = new FirestoreWorkoutLogRepository(client('b'));
    await repo.delete(workoutLogFromJson(submitted('b')));
    // Gone reads as missing, not refused, so screens watching it can say so.
    expect(await repo.getById('l1')).toBeNull();
    expect((await getDoc(sharedRef(client('a')))).exists()).toBe(false);
    await expect(getDoc(doc(client(null), COLLECTIONS.workoutLogs, 'l1'))).rejects.toThrow();
  });

  it('a Peach’s routines are theirs alone', async () => {
    const routine = (peachId: string, id = 'r1') =>
      routineToJson({
        id,
        peachId,
        name: 'Leg day',
        exercises: [exerciseLogEntry({ exerciseId: 'bb-back-squat', sets: [setLog({ reps: 5 })] })],
        updatedAt: now,
      });
    const mine = new FirestoreRoutineRepository(client('b'));
    await mine.save(routineFromJson(routine('b')));
    expect((await mine.forPeach('b')).map((r) => r.name)).toEqual(['Leg day']);
    await mine.save(routineFromJson({ ...routine('b'), name: 'Legs' }));
    expect((await mine.getById('r1'))?.name).toBe('Legs');

    // Nobody else reads, changes, takes over or deletes it.
    const ref = (db: Firestore, id = 'r1') => doc(db, COLLECTIONS.routines, id);
    await expect(getDoc(ref(client('a')))).rejects.toThrow();
    await expect(new FirestoreRoutineRepository(client('a')).forPeach('b')).rejects.toThrow();
    await expect(setDoc(ref(client('a')), routine('a'))).rejects.toThrow();
    await expect(setDoc(ref(client('b')), routine('a'))).rejects.toThrow();
    await expect(deleteDoc(ref(client('a')))).rejects.toThrow();
    // Nor saves one in someone else's name, or under another id.
    await expect(setDoc(ref(client('a'), 'r2'), routine('b', 'r2'))).rejects.toThrow();
    await expect(setDoc(ref(client('b'), 'r3'), routine('b', 'r4'))).rejects.toThrow();

    await mine.delete('r1');
    expect(await mine.forPeach('b')).toEqual([]);
  });

  it('members vote with their own ballot only', async () => {
    const ballot = (peachId: string) => ({
      crateId: 'c1',
      peachId,
      rules: rulesToJson(DEFAULT_RULES),
      updatedAt: now.toISOString(),
    });
    const ref = (db: Firestore, peachId: string) =>
      doc(db, COLLECTIONS.crates, 'c1', COLLECTIONS.ballots, peachId);
    await setDoc(ref(client('b'), 'b'), ballot('b'));
    await setDoc(ref(client('b'), 'b'), {
      ...ballot('b'),
      rules: rulesToJson({ ...DEFAULT_RULES, weights: categoryWeights({ reps: 100 }) }),
    });
    expect((await getDoc(ref(client('a'), 'b'))).data()?.['rules']['weights']['reps']).toBe(100);
    await expect(setDoc(ref(client('a'), 'b'), ballot('b'))).rejects.toThrow();
    await expect(setDoc(ref(client('c'), 'c'), ballot('c'))).rejects.toThrow();
    await expect(getDoc(ref(client('c'), 'b'))).rejects.toThrow();
  });

  it('members share their exercises in their own name only', async () => {
    const log = workoutLog({
      id: 'l1',
      peachId: 'b',
      startedAt: now,
      status: 'submitted',
      sharedWith: ['c1'],
      entries: [exerciseLogEntry({ exerciseId: 'bw-run', sets: [setLog({ meters: 5000 })] })],
    });
    const [shared] = sharedExercisesOf(log);
    const ref = (db: Firestore, key: string) =>
      doc(db, COLLECTIONS.crates, 'c1', COLLECTIONS.sharedExercises, key);
    await setDoc(ref(client('b'), 'bw-run__b'), sharedExerciseToJson(shared));
    // Again (an edited log) is fine.
    await setDoc(ref(client('b'), 'bw-run__b'), sharedExerciseToJson(shared));
    expect((await getDoc(ref(client('a'), 'bw-run__b'))).exists()).toBe(true);
    await expect(getDoc(ref(client('c'), 'bw-run__b'))).rejects.toThrow();
    // Not under someone else's key or name, and not by outsiders.
    await expect(
      setDoc(ref(client('a'), 'bw-run__b'), sharedExerciseToJson(shared)),
    ).rejects.toThrow();
    await expect(
      setDoc(ref(client('a'), 'bw-run__a'), sharedExerciseToJson(shared)),
    ).rejects.toThrow();
    await expect(
      setDoc(ref(client('c'), 'bw-run__c'), sharedExerciseToJson({ ...shared, peachId: 'c' })),
    ).rejects.toThrow();
    await expect(deleteDoc(ref(client('b'), 'bw-run__b'))).rejects.toThrow();
  });

  it('members dispute others’ workouts, and each sets only their own vote', async () => {
    const dispute = (openedBy: string, peachId: string) => ({
      id: 'd1',
      crateId: 'c1',
      logId: 'l1',
      peachId,
      target: 'bw-run',
      label: 'Run',
      snapshot: 'bw-run~x',
      openedBy,
      openedAt: now.toISOString(),
      votes: { [openedBy]: 'strike' },
    });
    const ref = (db: Firestore) => doc(db, COLLECTIONS.crates, 'c1', COLLECTIONS.disputes, 'd1');
    // Not your own workout, not with a vote to keep, not by outsiders.
    await expect(setDoc(ref(client('b')), dispute('b', 'b'))).rejects.toThrow();
    await expect(
      setDoc(ref(client('a')), { ...dispute('a', 'b'), votes: { a: 'keep', b: 'strike' } }),
    ).rejects.toThrow();
    await expect(setDoc(ref(client('c')), dispute('c', 'b'))).rejects.toThrow();
    await setDoc(ref(client('a')), dispute('a', 'b'));
    expect((await getDoc(ref(client('b')))).exists()).toBe(true);
    await expect(getDoc(ref(client('c')))).rejects.toThrow();

    // The opener changes their vote; the owner can't vote; nobody touches
    // another's vote or anything else.
    await updateDoc(ref(client('a')), { 'votes.a': 'keep' });
    await expect(updateDoc(ref(client('b')), { 'votes.b': 'keep' })).rejects.toThrow();
    await expect(updateDoc(ref(client('a')), { 'votes.b': 'strike' })).rejects.toThrow();
    await expect(updateDoc(ref(client('a')), { 'votes.a': 'maybe' })).rejects.toThrow();
    await expect(updateDoc(ref(client('a')), { label: 'Walk' })).rejects.toThrow();
    await expect(deleteDoc(ref(client('a')))).rejects.toThrow();
  });

  it('commitments are open to the Crate, written by their Peach until they lock', async () => {
    const hour = 3_600_000;
    const commitment = (peachId: string, locksAt: number, points = 120) => ({
      seasonId: 's1',
      roundId: 'r1',
      peachId,
      points,
      locksAt,
      updatedAt: now.toISOString(),
    });
    const ref = (db: Firestore, peachId: string, roundId = 'r1') =>
      doc(db, COLLECTIONS.seasons, 's1', COLLECTIONS.commitments, `${roundId}_${peachId}`);
    const future = Date.now() + 48 * hour;
    await seed(async (db) => {
      await setDoc(doc(db, COLLECTIONS.seasons, 's1'), { id: 's1', crateId: 'c1' });
      await setDoc(ref(db, 'a', 'r0'), { ...commitment('a', Date.now() - hour), roundId: 'r0' });
    });

    // b commits and raises it for next week; a sees it as it changes.
    await setDoc(ref(client('b'), 'b'), commitment('b', future));
    await setDoc(ref(client('b'), 'b'), commitment('b', future, 260));
    expect((await getDoc(ref(client('a'), 'b'))).data()?.['points']).toBe(260);
    // Outsiders don't.
    await expect(getDoc(ref(client('c'), 'b'))).rejects.toThrow();
    // A locked one can't change.
    await expect(
      setDoc(ref(client('a'), 'a', 'r0'), {
        ...commitment('a', Date.now() - hour, 0),
        roundId: 'r0',
      }),
    ).rejects.toThrow();

    // Nobody commits for someone else, past the lock, moves the lock,
    // locks it more than a week away, or commits below zero.
    await expect(setDoc(ref(client('a'), 'b'), commitment('b', future))).rejects.toThrow();
    await expect(
      setDoc(ref(client('a'), 'a'), commitment('a', Date.now() - hour)),
    ).rejects.toThrow();
    await expect(setDoc(ref(client('b'), 'b'), commitment('b', future + hour))).rejects.toThrow();
    await expect(
      setDoc(ref(client('a'), 'a'), commitment('a', Date.now() + 9 * 24 * hour)),
    ).rejects.toThrow();
    await expect(setDoc(ref(client('a'), 'a'), commitment('a', future, -5))).rejects.toThrow();
    await expect(setDoc(ref(client('c'), 'c'), commitment('c', future))).rejects.toThrow();
  });

  it('a Peach’s week plans are theirs alone', async () => {
    const plan = (peachId: string, weekStart = '2026-10-12') => ({
      peachId,
      weekStart,
      workouts: [],
      updatedAt: now.toISOString(),
    });
    const ref = (db: Firestore, key: string) => doc(db, COLLECTIONS.weekPlans, key);
    const mine = new FirestoreWeekPlanRepository(client('b'));
    await setDoc(ref(client('b'), 'b_2026-10-12'), plan('b'));
    expect(await mine.forPeach('b')).toHaveLength(1);
    // A week with no plan reads as missing, not as a refusal.
    expect((await getDoc(ref(client('a'), 'b_2026-10-19'))).exists()).toBe(false);

    // Nobody else reads or changes it, or saves one in another's name or key.
    await expect(getDoc(ref(client('a'), 'b_2026-10-12'))).rejects.toThrow();
    await expect(new FirestoreWeekPlanRepository(client('a')).forPeach('b')).rejects.toThrow();
    await expect(setDoc(ref(client('a'), 'b_2026-10-12'), plan('a'))).rejects.toThrow();
    await expect(
      setDoc(ref(client('a'), 'b_2026-10-19'), plan('b', '2026-10-19')),
    ).rejects.toThrow();
    await expect(setDoc(ref(client('a'), 'a_2026-10-19'), plan('a'))).rejects.toThrow();
    await expect(deleteDoc(ref(client('b'), 'b_2026-10-12'))).rejects.toThrow();
  });

  it('the owner deletes a Crate with everything under it; nobody else can', async () => {
    const under = (db: Firestore, ...path: string[]) => doc(db, COLLECTIONS.crates, 'c1', ...path);
    const season = (db: Firestore, ...path: string[]) =>
      doc(db, COLLECTIONS.seasons, 's1', ...path);
    const all = [
      (db: Firestore) => under(db, COLLECTIONS.sharedLogs, 'l1'),
      (db: Firestore) => under(db, COLLECTIONS.sharedExercises, 'x__b'),
      (db: Firestore) => under(db, COLLECTIONS.ballots, 'b'),
      (db: Firestore) => under(db, COLLECTIONS.disputes, 'd1'),
      (db: Firestore) => season(db, COLLECTIONS.rounds, 'r1'),
      (db: Firestore) => season(db, COLLECTIONS.matchups, 'm1'),
      (db: Firestore) => season(db, COLLECTIONS.commitments, 'r1_b'),
      (db: Firestore) => under(db, COLLECTIONS.memberships, 'b'),
      (db: Firestore) => season(db),
      (db: Firestore) => under(db),
    ];
    await seed(async (db) => {
      await setDoc(season(db), {
        id: 's1',
        crateId: 'c1',
        name: 'S',
        startWeek: '2026-10-12',
        weeks: 1,
        participantIds: ['a', 'b'],
        rules: rulesToJson(DEFAULT_RULES),
        status: 'active',
        createdAt: now.toISOString(),
      });
      for (const ref of all.slice(0, 7)) await setDoc(ref(db), { peachId: 'b', status: 'open' });
      await setDoc(doc(db, COLLECTIONS.workoutLogs, 'l1'), submitted('b'));
    });
    // Not a member's to delete, nor an outsider's (b's own log copy aside).
    for (const ref of all.slice(1)) await expect(deleteDoc(ref(client('b')))).rejects.toThrow();
    for (const ref of all) await expect(deleteDoc(ref(client('c')))).rejects.toThrow();
    // Not even its owner's, piece by piece: only the whole Crate, for good.
    for (const ref of all) await expect(deleteDoc(ref(client('a')))).rejects.toThrow();
    const mark = (uid: string, deleting: boolean) => updateDoc(under(client(uid)), { deleting });
    await setDoc(
      under(client('a'), COLLECTIONS.memberships, 'b'),
      { role: 'admin' },
      { merge: true },
    );
    await expect(mark('b', true)).rejects.toThrow();
    await mark('a', true);
    await expect(mark('a', false)).rejects.toThrow();

    const service = new CrateService(
      new FirestoreCrateRepository(client('a')),
      new FirestoreSeasonRepository(client('a')),
      new SequentialIdGenerator('a'),
    );
    await service.deleteCrate('c1', 'a');
    await loadRules(OPEN_RULES);
    for (const ref of all) expect((await getDoc(ref(client(null)))).exists()).toBe(false);
    await loadRules(RULES);
    // b's own workout is still theirs, and deletes though its copy is gone.
    const logs = new FirestoreWorkoutLogRepository(client('b'));
    const log = await logs.getById('l1');
    expect(log?.sharedWith).toEqual(['c1']);
    await logs.delete(log!);
    expect(await logs.getById('l1')).toBeNull();
  });

  it('only the owner deletes a Season, whole: they cancel it first, for good', async () => {
    const season = (db: Firestore, ...path: string[]) =>
      doc(db, COLLECTIONS.seasons, 's1', ...path);
    const under = [
      (db: Firestore) => season(db, COLLECTIONS.rounds, 'r1'),
      (db: Firestore) => season(db, COLLECTIONS.matchups, 'm1'),
      (db: Firestore) => season(db, COLLECTIONS.commitments, 'r1_b'),
      (db: Firestore) => season(db),
    ];
    await seed(async (db) => {
      await setDoc(season(db), {
        id: 's1',
        crateId: 'c1',
        name: 'S',
        startWeek: '2026-10-12',
        weeks: 1,
        participantIds: ['a', 'b'],
        rules: rulesToJson(DEFAULT_RULES),
        status: 'active',
        createdAt: now.toISOString(),
      });
      for (const ref of under.slice(0, 3)) await setDoc(ref(db), { peachId: 'b', status: 'open' });
      await updateDoc(doc(db, COLLECTIONS.crates, 'c1', COLLECTIONS.memberships, 'b'), {
        role: 'admin',
      });
    });
    const status = (uid: string, to: string) => updateDoc(season(client(uid)), { status: to });
    // Under way, not even the owner takes a piece out of it.
    for (const ref of under) await expect(deleteDoc(ref(client('a')))).rejects.toThrow();
    await expect(status('b', 'cancelled')).rejects.toThrow();
    await status('a', 'cancelled');
    await expect(status('a', 'active')).rejects.toThrow();
    for (const ref of under) await expect(deleteDoc(ref(client('b')))).rejects.toThrow();
    await new FirestoreSeasonRepository(client('a')).delete('s1');
    await loadRules(OPEN_RULES);
    for (const ref of under) expect((await getDoc(ref(client(null)))).exists()).toBe(false);
  });

  it('managers change a Season’s name, start and length, but not weeks under way', async () => {
    const repo = (uid: string) => new FirestoreSeasonRepository(client(uid));
    const season = seasonFromJson({
      id: 's1',
      crateId: 'c1',
      name: 'S',
      startWeek: '2026-10-12',
      weeks: 3,
      participantIds: ['a', 'b'],
      rules: rulesToJson(DEFAULT_RULES),
      status: 'scheduled',
      createdAt: now.toISOString(),
    });
    const schedule = new RoundRobinScheduler(new SequentialIdGenerator('s')).schedule(season);
    await repo('a').save(season);
    await repo('a').saveSchedule(schedule.rounds, schedule.matchups);
    const week = (i: number) => ({
      rounds: [schedule.rounds[i]],
      matchups: schedule.matchups.filter((m) => m.roundId === schedule.rounds[i].id),
    });
    const none = { rounds: [], matchups: [] };

    const shorter = { ...season, name: 'Short', weeks: 2 };
    await expect(repo('b').reschedule(shorter, week(2), none)).rejects.toThrow();
    await expect(repo('b').save({ ...season, name: 'Mine' })).rejects.toThrow();
    await repo('a').reschedule(shorter, week(2), none);
    expect(await repo('a').roundsOf('s1')).toHaveLength(2);
    await repo('a').reschedule(season, none, week(2));
    expect(await repo('a').roundsOf('s1')).toHaveLength(3);

    // Opened by any member's device; then it stays.
    await repo('b').saveRound({ ...schedule.rounds[0], status: 'open' });
    await expect(repo('a').reschedule(season, week(0), none)).rejects.toThrow();
  });

  it('a Season’s frozen rules cannot change', async () => {
    const season = {
      id: 's1',
      crateId: 'c1',
      name: 'S',
      startWeek: '2026-10-12',
      weeks: 2,
      participantIds: ['a', 'b'],
      rules: rulesToJson(DEFAULT_RULES),
      status: 'scheduled',
      createdAt: now.toISOString(),
    };
    await setDoc(doc(client('a'), COLLECTIONS.seasons, 's1'), season);
    // Any member advances the status...
    await setDoc(doc(client('b'), COLLECTIONS.seasons, 's1'), { ...season, status: 'active' });
    // ...but nobody rewrites the rules.
    await expect(
      setDoc(doc(client('a'), COLLECTIONS.seasons, 's1'), {
        ...season,
        rules: rulesToJson({ ...DEFAULT_RULES, weights: categoryWeights({ ride: 100 }) }),
      }),
    ).rejects.toThrow();
  });
});
