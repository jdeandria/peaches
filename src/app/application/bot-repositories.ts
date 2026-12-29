import { from, Observable } from 'rxjs';

import { SharedExercise, sharedExercisesOf } from '../domain/models/crate-exercise';
import { botPeach, crateIdOfBot, CrateBot, findBot, isBotId } from '../domain/models/bot';
import { Crate } from '../domain/models/crate';
import { Peach } from '../domain/models/peach';
import { WorkoutLog } from '../domain/models/workout-log';
import { CrateRepository, PeachRepository, WorkoutLogRepository } from '../domain/repositories';
import { BotTrainer, parseBotLogId } from '../domain/services/bot-trainer';

/** How far back a Crate's activity and exercises look for bots' workouts. */
const RECENT_MS = 28 * 86_400_000;

export interface BotRepositoriesDeps {
  readonly peaches: PeachRepository;
  readonly crates: CrateRepository;
  readonly logs: WorkoutLogRepository;
  readonly trainer: BotTrainer;
  readonly clock: () => Date;
}

/**
 * Makes a Crate's bots read like any other crate-mate: their profiles come
 * back from the Peach repository and their finished workouts from the
 * Crate's shared logs (and so its activity, its exercises and every
 * matchup). Nothing about a bot is stored but its entry on the Crate; the
 * rest is worked out by {@link BotTrainer} as it's read, so every device
 * sees the same bots doing the same things.
 *
 * Writes pass straight through: a bot never writes anything.
 */
export function withBots(deps: BotRepositoriesDeps): {
  peaches: PeachRepository;
  logs: WorkoutLogRepository;
} {
  const { peaches, crates, logs, trainer, clock } = deps;

  /** The Crate and its bots, or null when it has none. */
  const botsOf = async (crateId: string): Promise<{ crate: Crate; bots: CrateBot[] } | null> => {
    const crate = await crates.getById(crateId);
    return crate && crate.bots.length > 0 ? { crate, bots: [...crate.bots] } : null;
  };

  const botProfiles = async (ids: readonly string[]): Promise<Peach[]> => {
    const byCrate = new Map<string, string[]>();
    for (const id of ids) {
      const crateId = crateIdOfBot(id);
      if (crateId) byCrate.set(crateId, [...(byCrate.get(crateId) ?? []), id]);
    }
    const found: Peach[] = [];
    for (const [crateId, botIds] of byCrate) {
      const crate = await crates.getById(crateId);
      if (!crate) continue;
      for (const id of botIds) {
        const bot = findBot(crate, id);
        if (bot) found.push(botPeach(bot, crate));
      }
    }
    return found;
  };

  const botLogs = async (crateId: string, from: Date, to: Date): Promise<WorkoutLog[]> => {
    const found = await botsOf(crateId);
    if (!found) return [];
    const now = clock();
    return found.bots.flatMap((bot) => trainer.logs(bot, found.crate, from, to, now));
  };

  const peachRepository = decorate<PeachRepository>(peaches, {
    async getById(id) {
      return isBotId(id) ? ((await botProfiles([id]))[0] ?? null) : peaches.getById(id);
    },
    async getByIds(ids) {
      const all = [...ids];
      const [people, bots] = await Promise.all([
        peaches.getByIds(all.filter((id) => !isBotId(id))),
        botProfiles(all.filter(isBotId)),
      ]);
      return [...people, ...bots];
    },
    watch(id): Observable<Peach | null> {
      return isBotId(id) ? from(peachRepository.getById(id)) : peaches.watch(id);
    },
  });

  const logRepository = decorate<WorkoutLogRepository>(logs, {
    async getShared(crateId, logId) {
      const parsed = parseBotLogId(logId);
      if (!parsed) return logs.getShared(crateId, logId);
      const found = await botsOf(crateId);
      const bot = found && findBot(found.crate, parsed.botId);
      return bot ? trainer.log(bot, found.crate, logId, clock()) : null;
    },
    async sharedWith(crateId, from, to) {
      const [people, bots] = await Promise.all([
        logs.sharedWith(crateId, from, to),
        botLogs(crateId, from, to),
      ]);
      return newestFirst([...people, ...bots]);
    },
    async recentlySharedWith(crateId, limit) {
      const now = clock();
      const [people, bots] = await Promise.all([
        logs.recentlySharedWith(crateId, limit),
        botLogs(crateId, new Date(now.getTime() - RECENT_MS), now),
      ]);
      return newestFirst([...people, ...bots]).slice(0, limit);
    },
    async exercisesSharedWith(crateId) {
      const now = clock();
      const [people, bots] = await Promise.all([
        logs.exercisesSharedWith(crateId),
        botLogs(crateId, new Date(now.getTime() - RECENT_MS), now),
      ]);
      // One per exercise per bot, as last logged.
      const latest = new Map<string, SharedExercise>();
      for (const shared of bots.flatMap(sharedExercisesOf)) {
        const key = `${shared.exercise.id}__${shared.peachId}`;
        const seen = latest.get(key);
        if (!seen || seen.lastLoggedAt < shared.lastLoggedAt) latest.set(key, shared);
      }
      return [...people, ...latest.values()];
    },
  });

  return { peaches: peachRepository, logs: logRepository };
}

function newestFirst(logs: WorkoutLog[]): WorkoutLog[] {
  return logs.sort((a, b) => b.startedAt.getTime() - a.startedAt.getTime());
}

/**
 * `inner` with some of its methods replaced; the rest are its own, bound to
 * it (repositories are classes, so their methods live on the prototype).
 */
function decorate<T extends object>(inner: T, overrides: Partial<T>): T {
  return new Proxy(inner, {
    get(target, prop) {
      if (Object.prototype.hasOwnProperty.call(overrides, prop)) {
        return (overrides as Record<PropertyKey, unknown>)[prop];
      }
      const value: unknown = Reflect.get(target, prop, target);
      return typeof value === 'function' ? value.bind(target) : value;
    },
  });
}
