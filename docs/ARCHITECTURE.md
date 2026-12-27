# Architecture

## Layers

```
ui (Angular components)  ──►  state (signals, DI)  ──►  application  ──►  domain
                                                            ▲               ▲
                                        data (repositories) ┴───────────────┘
```

* **domain** is plain TypeScript with no framework imports (RxJS appears only
  as the `Observable` type on repository `watch*` methods). It holds
  models, the exercise catalog and the services that do the thinking:
  turning logs and plans into points, tallying votes and disputes,
  scheduling, standings. Nothing
  here knows about Angular
  or a database, which is why it is where most tests live.
* **application** holds use cases (`CrateService`, `SeasonService`,
  `LoggingService`, `PlanService`, `VotingService`, `DisputeService`,
  `SessionService`), the
  `AuthService` boundary with a `DemoAuthService`, and `AppContainer`, the
  single composition root. Also framework-free.
* **data** implements the repository interfaces twice: in memory (demo
  mode, tests) and on Firestore with the Firebase JS SDK. `startBackend` in
  `state/backend.ts` is the only place that knows which is which; the
  Firebase SDK is loaded lazily so the demo build never downloads it. The
  Firestore repositories are contract-tested against the Firestore emulator,
  and the whole application-level lifecycle suite (`src/testing/`) runs
  against both backends.
* **state** is the Angular glue: injection tokens for the container, auth
  and clock; `AppState`, which exposes the signed-in Peach's live data as
  signals and gives components `query()` (one-shot, refetched after every
  mutation) and `watch()` (live stream) helpers; router guards; and the
  `Pwa` service (update prompts, and how this browser installs the app).
* **ui** is Angular Material (M3) plus in-house Material 3 Expressive
  components. Pages read `AppState` and call services; they never touch
  repositories directly.

### Conventions

* Enums are string unions backed by `as const` lists, and their strings are
  the stored names, so documents stay readable as enums are added.
* Models are readonly interfaces with free functions for derived values
  (`isBye(m)`, `totalReps(e)`) and `xxxFromJson` / `xxxToJson` for
  storage. Instants are `Date`; calendar dates are `LocalDate`, a branded
  `yyyy-MM-dd` string that compares with `===` and sorts with `<`.
* Randomness that two devices must agree on uses `SeededRandom`
  (mulberry32) seeded from `stableHash` (FNV-1a), never `Math.random`.

## Data model

```
Exercise (catalog, versioned, shipped)
Peach ──< WorkoutLog (private; shared on submit) ──> copies under each Crate
  │                                                  └─> SharedExercise per entry
  └──< CrateMembership >── Crate ──< Season ──< Round (a week) ──< Matchup
                             │          └──< Commitment (one per Peach per week)
                             ├──< Ballot (one per member)
                             └──< Dispute (about a shared log)
```

| Entity | Identity | Notes |
| --- | --- | --- |
| `Peach` | `id` | Global profile: time zone, units, and `locations` (where they train and the equipment there). |
| `Exercise` | slug `id` | Reference data. Classified by movement pattern, muscles, equipment, modality, measurement, difficulty, MET. `distanceKindOf` says which distance category it scores. |
| `Crate` | `id` | Group with `inviteCode`, time zone, `CrateSettings` (the grace period) and its `bots`. |
| `CrateBot` | `bot_<crateId>_<n>` (in the Crate) | A computer-played crate-mate: name, level, style, when it was added and removed. Plays under its id like a Peach; everything it does is derived (below). |
| `CrateMembership` | `(crateId, peachId)` | Role and status. A Peach can be in many Crates. |
| `Ballot` | `(crateId, peachId)` | A member's vote on the `ScoringRules`: a split of 100 points across the categories, and the plan rules. |
| `SharedExercise` | `(crateId, exerciseId, peachId)` | An exercise a member has logged, as their Crate sees it: how it is logged and who logged it. Written whenever a log is shared. |
| `Dispute` | `(crateId, id)` | A member questioning one exercise (or the session time) of a shared log: the numbers' `snapshot` and each member's vote. |
| `Season` | `id` | A tournament: a start Monday and a number of weeks, frozen `participantIds` and frozen `rules` (weights and plan rules). |
| `Round` | `id` | One week (`weekStart`, a Monday in the Crate's zone). |
| `Matchup` | `id` | Home vs away for a week (away null = bye). Holds the `MatchupResult` once the week closes. |
| `WeekPlan` | `(peachId, weekStart)` | A Peach's plan for a week: `PlannedWorkout`s, each on a day, with a location, exercises and target sets, and the `logId` it was launched into. Private to the Peach. |
| `Commitment` | `(seasonId, roundId, peachId)` | What the Peach's plan for that week is worth under the Season's weights. Follows the plan until `locksAt` (when the week starts), then fixed. Readable by the Crate. |
| `WorkoutLog` | `id` | What a Peach did: entries per exercise (each with how it is logged copied in: name, track, load, distance kind), sets, the session clock, notes. Belongs to the Peach; `sharedWith` lists the Crates it is shared with. Custom exercises exist only in entries (ids start `custom-`). |
| `WorkoutLog.plan` | (in the log) | While a draft: the exercises the Peach means to do, with target sets; the n-th set done of an exercise is its n-th planned set. Only done sets are `entries`; the plan is cleared on submit. |
| `Routine` | `id` | A plan a Peach saved under a name: exercises with target sets. Private to the Peach. |

Derived, never stored: category totals and points, what a planned
workout is worth, week scores (workouts and the plan's bonus or penalty),
live matchup scores, the Crate's current rules (the tally of
ballots), dispute outcomes, standings, and everything bots do.

### Bots

A bot (`models/bot.ts`, DECISIONS.md #41) is stored only as an entry on
its Crate. `BotTrainer` (`domain/services/bot-trainer.ts`) works out, as a
pure function of the bot, the week and the Crate's zone, what it plans
each week and the workouts it does. `withBots`
(`application/bot-repositories.ts`) layers that over the backend's
repositories in `AppContainer`: bot ids resolve to profiles, a Crate's
shared logs include its bots' finished workouts (so its activity,
exercises and matchups do), and a bot's commitment is its plan's worth
under the Season's weights. So services and screens read bots like any
crate-mate, and both backends stay unaware of them. Seasons add the
Crate's bots to their participants when scheduled; memberships, ballots
and dispute majorities are Peaches only. The container's clock decides
which of a bot's workouts are done yet.

### Decisions worth knowing

* **Calendar dates are a value type (`LocalDate`)**, not `DateTime`, so a
  matchup week cannot drift across zones. Conversion happens at the edge
  using the Crate's time zone.
* **Logs belong to the Peach, not to a Crate or Matchup.** One log counts
  in every Crate the Peach is in, each Crate scoring it with its own
  weights. Matchups find their logs by Crate and week.
* **Scoring is raw totals per category**, weighted by the Crate's vote,
  plus a bonus for hitting the week's plan or a penalty for falling
  short of it (see [SCORING.md](SCORING.md)).
* **Rules are frozen per Season**, so votes never re-score past weeks.
* **Disputes are scored, not applied**: a struck metric is removed from a
  log when a Crate scores it (`withoutStruck`), so the log itself never
  changes and other Crates are unaffected.
* **Standings are recomputed from matchups**, so they can never disagree
  with results.
* **Hand-written JSON**, no decorators or code generation: the domain stays
  plain TypeScript and the stored shape is explicit.

## Firestore layout

Each repository method maps onto one indexed query.

```
peaches/{peachId}
crates/{crateId}
crates/{crateId}/memberships/{peachId}        (+ collectionGroup on peachId)
crates/{crateId}/logs/{logId}                 (copies of shared logs; range on startedAt)
crates/{crateId}/exercises/{exerciseId}__{peachId}
crates/{crateId}/ballots/{peachId}
crates/{crateId}/disputes/{logId}~{snapshot}  (logId in; range on openedAt)
seasons/{seasonId}                            (crateId field, indexed)
seasons/{seasonId}/rounds/{roundId}
seasons/{seasonId}/matchups/{matchupId}       (peachIds, weekStart; collectionGroup)
seasons/{seasonId}/commitments/{roundId}_{peachId} (locksAt in epoch ms)
workoutLogs/{logId}                           (peachId)
routines/{routineId}                          (peachId)
weekPlans/{peachId}_{weekStart}               (peachId)
```

Matchup documents carry denormalised `peachIds` and `weekStart` fields so
"my matchups" is a single collection-group query. A Peach's own
`workoutLogs` (drafts included, with their plans) and `routines` are readable
only by them; submitting (or
editing a submitted log) writes the log, a copy under each Crate it is
shared with and each Crate's `exercises` in one batch, and Crate members
read those copies to score matchups, show activity and dispute.
`firestore.rules` follows membership: a Peach reads a Crate's Seasons,
shared logs, exercises, ballots and disputes only while their membership is
active (memberships, rounds and matchups are found by collection-group
queries, which rules can't tie to a Crate, so any signed-in Peach can read
those); shared copies and exercises are written only by their Peach, and
only once submitted; a member writes only their own ballot; a dispute is
opened by a member other than the log's owner, and afterwards each member
but the owner may change only their own vote; a commitment is written by
its Peach only before it locks (and never below zero), and read by any
member at any time; a week plan is read and written by its Peach alone;
only owners/admins write schedules or change a Season's name, start or
length (weeks that have opened can't be taken off), and nobody changes a
Season's participants or rules. A Crate's owner can delete it: they mark it
`deleting`, which can't be undone, and only then do the rules let them
delete what's under it and its Seasons, then the Crate itself. If that's
cut short, deleting it again finishes the job. Deleting (or resetting) one
Season works the same way: its Crate's owner sets it to `cancelled`, for
good, and only then can delete it.
`src/app/data/firestore/firestore-rules.spec.ts` tests these rules on the
emulator.

### No server

Everything runs on the client against Firestore; there are no Cloud
Functions or Cloud Run services. Weeks open and close when any member's
device notices they are due (`syncPeach` on launch, on refresh, and when
the installed app returns to the foreground). That is safe because the work
is idempotent and convergent:

* opening a week only marks it and its matchups open;
* closing scores the logs shared with the Crate in that week, the Crate's
  struck disputes and the locked commitments with a pure function and the
  Season's frozen rules, so two devices closing the same week write
  identical results;
* security rules let any active member advance round, matchup and season
  state but never change who plays whom, when, or what counts.

The trade-off is trust: a member could hand-edit results through the API.
That matches the honour-system decision; if it ever matters, the
scoring step is the one piece that would move server-side.
