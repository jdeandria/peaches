import { combineLatest, distinctUntilChanged, map, Observable } from 'rxjs';

import { Repositories } from '../../application/app-container';
import { LocalDate } from '../../domain/core/local-date';
import { Ballot } from '../../domain/models/ballot';
import { Crate, CrateMembership, isActiveMembership } from '../../domain/models/crate';
import {
  SharedExercise,
  sharedExerciseKey,
  sharedExercisesOf,
} from '../../domain/models/crate-exercise';
import { Commitment, commitmentKey } from '../../domain/models/commitment';
import { Dispute, DisputeVote } from '../../domain/models/dispute';
import { Peach } from '../../domain/models/peach';
import { byRoutineName, Routine } from '../../domain/models/routine';
import { involves, Matchup, Round, Schedule, Season } from '../../domain/models/season';
import { WeekPlan, weekPlanKey } from '../../domain/models/week-plan';
import { isSubmitted, WorkoutLog } from '../../domain/models/workout-log';
import {
  BallotRepository,
  CrateRepository,
  DisputeRepository,
  PeachRepository,
  RoutineRepository,
  SeasonRepository,
  WeekPlanRepository,
  WorkoutLogRepository,
} from '../../domain/repositories';
import { InMemoryStore } from './in-memory-store';

const byName = (a: Crate, b: Crate) => a.name.localeCompare(b.name);
const newestSeasonFirst = (a: Season, b: Season) => b.createdAt.getTime() - a.createdAt.getTime();
const newestLogFirst = (a: WorkoutLog, b: WorkoutLog) =>
  b.startedAt.getTime() - a.startedAt.getTime();

function present<T>(values: Iterable<T | null>): T[] {
  return [...values].filter((v): v is T => v !== null);
}

export class InMemoryPeachRepository implements PeachRepository {
  private readonly store = new InMemoryStore<Peach>((p) => p.id);

  async getById(id: string): Promise<Peach | null> {
    return this.store.get(id);
  }

  async getByIds(ids: Iterable<string>): Promise<Peach[]> {
    return present([...ids].map((id) => this.store.get(id)));
  }

  async save(peach: Peach): Promise<void> {
    this.store.put(peach);
  }

  watch(id: string): Observable<Peach | null> {
    return this.store.watch(() => this.store.get(id)).pipe(distinctUntilChanged());
  }
}

export class InMemoryCrateRepository implements CrateRepository {
  private readonly crates = new InMemoryStore<Crate>((c) => c.id);
  private readonly memberships = new InMemoryStore<CrateMembership>(
    (m) => `${m.crateId}:${m.peachId}`,
  );

  async getById(id: string): Promise<Crate | null> {
    return this.crates.get(id);
  }

  async getByInviteCode(inviteCode: string): Promise<Crate | null> {
    const code = inviteCode.trim().toUpperCase();
    return this.crates.values.find((c) => c.inviteCode.toUpperCase() === code) ?? null;
  }

  async save(crate: Crate): Promise<void> {
    this.crates.put(crate);
  }

  async membershipsOf(crateId: string): Promise<CrateMembership[]> {
    return this.memberships.where((m) => m.crateId === crateId);
  }

  async membershipsFor(peachId: string): Promise<CrateMembership[]> {
    return this.memberships.where((m) => m.peachId === peachId);
  }

  async saveMembership(membership: CrateMembership): Promise<void> {
    this.memberships.put(membership);
  }

  async beginDelete(): Promise<void> {
    // Nothing guards a Crate's contents here.
  }

  /** What else is under it lives in other repositories, unreachable without it. */
  async delete(crateId: string): Promise<void> {
    this.memberships.removeWhere((m) => m.crateId === crateId);
    this.crates.remove(crateId);
  }

  watchCratesFor(peachId: string): Observable<Crate[]> {
    // Re-run the query whenever either store changes.
    return combineLatest([this.crates.changes, this.memberships.changes]).pipe(
      map(() => {
        const ids = new Set(
          this.memberships
            .where((m) => m.peachId === peachId && isActiveMembership(m))
            .map((m) => m.crateId),
        );
        return this.crates.where((c) => ids.has(c.id)).sort(byName);
      }),
    );
  }
}

export class InMemorySeasonRepository implements SeasonRepository {
  private readonly seasons = new InMemoryStore<Season>((s) => s.id);
  private readonly rounds = new InMemoryStore<Round>((r) => r.id);
  private readonly matchups = new InMemoryStore<Matchup>((m) => m.id);
  private readonly commitments = new InMemoryStore<Commitment>((c) =>
    commitmentKey(c.roundId, c.peachId),
  );

  async getById(id: string): Promise<Season | null> {
    return this.seasons.get(id);
  }

  async forCrate(crateId: string): Promise<Season[]> {
    return this.seasons.where((s) => s.crateId === crateId).sort(newestSeasonFirst);
  }

  async save(season: Season): Promise<void> {
    this.seasons.put(season);
  }

  watchForCrate(crateId: string): Observable<Season[]> {
    return this.seasons.watch((all) =>
      all.filter((s) => s.crateId === crateId).sort(newestSeasonFirst),
    );
  }

  async getRound(id: string): Promise<Round | null> {
    return this.rounds.get(id);
  }

  async roundsOf(seasonId: string): Promise<Round[]> {
    return this.rounds.where((r) => r.seasonId === seasonId).sort((a, b) => a.index - b.index);
  }

  async saveRound(round: Round): Promise<void> {
    this.rounds.put(round);
  }

  async getMatchup(id: string): Promise<Matchup | null> {
    return this.matchups.get(id);
  }

  async matchupsOf(seasonId: string): Promise<Matchup[]> {
    return this.matchups.where((m) => m.seasonId === seasonId);
  }

  async matchupsInRound(roundId: string): Promise<Matchup[]> {
    return this.matchups.where((m) => m.roundId === roundId);
  }

  async matchupsFor(peachId: string): Promise<Matchup[]> {
    return this.matchups.where((m) => involves(m, peachId));
  }

  async saveMatchup(matchup: Matchup): Promise<void> {
    this.matchups.put(matchup);
  }

  async saveSchedule(rounds: readonly Round[], matchups: readonly Matchup[]): Promise<void> {
    this.rounds.putAll(rounds);
    this.matchups.putAll(matchups);
  }

  async reschedule(season: Season, removed: Schedule, added: Schedule): Promise<void> {
    const rounds = new Set(removed.rounds.map((r) => r.id));
    const matchups = new Set(removed.matchups.map((m) => m.id));
    this.rounds.removeWhere((r) => rounds.has(r.id));
    this.matchups.removeWhere((m) => matchups.has(m.id));
    await this.saveSchedule(added.rounds, added.matchups);
    this.seasons.put(season);
  }

  async delete(seasonId: string): Promise<void> {
    this.commitments.removeWhere((c) => c.seasonId === seasonId);
    this.matchups.removeWhere((m) => m.seasonId === seasonId);
    this.rounds.removeWhere((r) => r.seasonId === seasonId);
    this.seasons.remove(seasonId);
  }

  watchMatchupsFor(peachId: string): Observable<Matchup[]> {
    return this.matchups.watch((all) => all.filter((m) => involves(m, peachId)));
  }

  async getCommitment(
    _seasonId: string,
    roundId: string,
    peachId: string,
  ): Promise<Commitment | null> {
    return this.commitments.get(commitmentKey(roundId, peachId));
  }

  async saveCommitment(commitment: Commitment): Promise<void> {
    this.commitments.put(commitment);
  }
}

export class InMemoryWorkoutLogRepository implements WorkoutLogRepository {
  private readonly store = new InMemoryStore<WorkoutLog>((l) => l.id);
  private readonly exercises = new InMemoryStore<SharedExercise>(
    (e) => `${e.crateId}:${sharedExerciseKey(e.exercise.id, e.peachId)}`,
  );

  async getById(id: string): Promise<WorkoutLog | null> {
    return this.store.get(id);
  }

  async forPeach(peachId: string): Promise<WorkoutLog[]> {
    return this.store.where((l) => l.peachId === peachId).sort(newestLogFirst);
  }

  async save(log: WorkoutLog): Promise<void> {
    this.store.put(log);
  }

  /** The shared copies are the log itself. */
  async saveSubmitted(log: WorkoutLog): Promise<void> {
    this.store.put(log);
    this.exercises.putAll(sharedExercisesOf(log));
  }

  /** The shared copies are the log itself, so they go with it. */
  async delete(log: WorkoutLog): Promise<void> {
    this.store.remove(log.id);
  }

  async getShared(crateId: string, logId: string): Promise<WorkoutLog | null> {
    const log = this.store.get(logId);
    return log && this.isShared(log, crateId) ? log : null;
  }

  async sharedWith(crateId: string, from: Date, to: Date): Promise<WorkoutLog[]> {
    return this.store
      .where((l) => this.isShared(l, crateId) && l.startedAt >= from && l.startedAt < to)
      .sort(newestLogFirst);
  }

  async recentlySharedWith(crateId: string, limit: number): Promise<WorkoutLog[]> {
    return this.store
      .where((l) => this.isShared(l, crateId))
      .sort(newestLogFirst)
      .slice(0, limit);
  }

  async exercisesSharedWith(crateId: string): Promise<SharedExercise[]> {
    return this.exercises.where((e) => e.crateId === crateId);
  }

  watch(id: string): Observable<WorkoutLog | null> {
    return this.store.watch(() => this.store.get(id)).pipe(distinctUntilChanged());
  }

  watchForPeach(peachId: string): Observable<WorkoutLog[]> {
    return this.store.watch((all) => all.filter((l) => l.peachId === peachId).sort(newestLogFirst));
  }

  private isShared(log: WorkoutLog, crateId: string): boolean {
    return isSubmitted(log) && log.sharedWith.includes(crateId);
  }
}

export class InMemoryBallotRepository implements BallotRepository {
  private readonly store = new InMemoryStore<Ballot>((b) => `${b.crateId}:${b.peachId}`);

  async forCrate(crateId: string): Promise<Ballot[]> {
    return this.store.where((b) => b.crateId === crateId);
  }

  async save(ballot: Ballot): Promise<void> {
    this.store.put(ballot);
  }
}

export class InMemoryDisputeRepository implements DisputeRepository {
  private readonly store = new InMemoryStore<Dispute>((d) => `${d.crateId}:${d.id}`);

  async get(crateId: string, id: string): Promise<Dispute | null> {
    return this.store.get(`${crateId}:${id}`);
  }

  async forLogs(crateId: string, logIds: Iterable<string>): Promise<Dispute[]> {
    const ids = new Set(logIds);
    return this.store.where((d) => d.crateId === crateId && ids.has(d.logId));
  }

  async openedSince(crateId: string, since: Date): Promise<Dispute[]> {
    return this.store
      .where((d) => d.crateId === crateId && d.openedAt >= since)
      .sort((a, b) => b.openedAt.getTime() - a.openedAt.getTime());
  }

  async create(dispute: Dispute): Promise<void> {
    if (await this.get(dispute.crateId, dispute.id)) throw new Error('Dispute already exists');
    this.store.put(dispute);
  }

  async vote(crateId: string, id: string, peachId: string, vote: DisputeVote): Promise<void> {
    const dispute = await this.get(crateId, id);
    if (dispute) this.store.put({ ...dispute, votes: { ...dispute.votes, [peachId]: vote } });
  }
}

export class InMemoryRoutineRepository implements RoutineRepository {
  private readonly store = new InMemoryStore<Routine>((r) => r.id);

  async getById(id: string): Promise<Routine | null> {
    return this.store.get(id);
  }

  async forPeach(peachId: string): Promise<Routine[]> {
    return this.store.where((r) => r.peachId === peachId).sort(byRoutineName);
  }

  async save(routine: Routine): Promise<void> {
    this.store.put(routine);
  }

  async delete(id: string): Promise<void> {
    this.store.remove(id);
  }

  watchForPeach(peachId: string): Observable<Routine[]> {
    return this.store.watch((all) => all.filter((r) => r.peachId === peachId).sort(byRoutineName));
  }
}

const newestWeekFirst = (a: WeekPlan, b: WeekPlan) =>
  a.weekStart < b.weekStart ? 1 : a.weekStart > b.weekStart ? -1 : 0;

export class InMemoryWeekPlanRepository implements WeekPlanRepository {
  private readonly store = new InMemoryStore<WeekPlan>((p) => weekPlanKey(p.peachId, p.weekStart));

  async get(peachId: string, weekStart: LocalDate): Promise<WeekPlan | null> {
    return this.store.get(weekPlanKey(peachId, weekStart));
  }

  async forPeach(peachId: string): Promise<WeekPlan[]> {
    return this.store.where((p) => p.peachId === peachId).sort(newestWeekFirst);
  }

  async save(plan: WeekPlan): Promise<void> {
    this.store.put(plan);
  }

  watch(peachId: string, weekStart: LocalDate): Observable<WeekPlan | null> {
    return this.store
      .watch(() => this.store.get(weekPlanKey(peachId, weekStart)))
      .pipe(distinctUntilChanged());
  }

  watchForPeach(peachId: string): Observable<WeekPlan[]> {
    return this.store.watch((all) =>
      all.filter((p) => p.peachId === peachId).sort(newestWeekFirst),
    );
  }
}

/** A fresh, empty set of in-memory repositories. */
export function inMemoryRepositories(): Repositories {
  return {
    peaches: new InMemoryPeachRepository(),
    crates: new InMemoryCrateRepository(),
    seasons: new InMemorySeasonRepository(),
    logs: new InMemoryWorkoutLogRepository(),
    ballots: new InMemoryBallotRepository(),
    disputes: new InMemoryDisputeRepository(),
    routines: new InMemoryRoutineRepository(),
    plans: new InMemoryWeekPlanRepository(),
  };
}
