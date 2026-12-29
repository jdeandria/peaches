# Scoring

How a workout turns into fantasy points, and how a week's matchup is
decided. The code is in `src/app/domain/services/` (`metric-extractor.ts`,
`scoring-service.ts`, `ballot-tally.ts`, `plausibility.ts`), the
categories and rules in `src/app/domain/models/scoring.ts` and disputes in
`models/dispute.ts`. The reasoning is in [DECISIONS.md](DECISIONS.md) #3,
#18, #19, #23, #24 and #26–#28.

A week's score is the points of the workouts logged in it:

```
week score = Σ workout points
```

There is nothing else in it: no plan, bonus or penalty (DECISIONS.md #24).

## 1. A log becomes category totals

`MetricExtractor.extract(log)` reads only the numbers in the sets, so
catalog and custom exercises score alike:

| Category | Unit | Par | From |
| --- | --- | --- | --- |
| Run & walk | km | 5 | metres on entries whose distance kind is `runWalk` |
| Ride | km | 20 | metres on `ride` entries |
| Swim & row | m | 2,000 | metres on `swimRow` entries |
| Weight moved | kg | 5,000 | Σ reps × load over every set |
| Reps | reps | 150 | every rep, loaded or not |
| Active minutes | min | 45 | Σ timed seconds, or the session time, whichever is more |

An entry's distance kind is copied in when it is logged. For catalog
exercises it comes from `distanceKindOf` (`exercises/loggable.ts`): only
locomotion travels; bikes ride, rowers and pools are swim & row, everything
on foot is run & walk. Carries and crawls count metres but no distance
category, so they score through reps, weight and time. Exercises a Peach
makes up while logging choose how they are logged (reps, reps with weight,
time, or distance of a kind), which decides how they score.

Session time adds up as sets are logged: the time from one thing logged
to the next, breaks of over an hour aside (DECISIONS.md #27). The Peach
can correct it later. When each set was logged, and when each exercise was
started, are kept for the timeline and don't score.

## 2. Totals become workout points

```
points(category) = weight(category) × amount / par(category)
workout points   = Σ points, rounded to 0.01
```

A category's **weight** is the points for one par. With 25 on run & walk, a
5 km run is worth 25 and a 10 km run 50. Points are linear, so a week of
logs scores the same summed per log or all at once.

Worked example (weights: run & walk 25, weight moved 20, active minutes
20). A week's workouts add up to 16.2 km, 8,400 kg and 195 min, so
81 + 33.6 + 86.67 = 201.27 points.

## 3. Crates vote on the rules

Each member's ballot splits a budget of 100 across the six categories, and
can change any time. The Crate's weights are the mean of its **current**
members' ballots, rounded with the largest-remainder method so they still
add up to 100 (ties go to the earlier category). With no ballots, the
defaults are 20 / 10 / 10 / 20 / 20 / 20.

When a Season is scheduled it copies the current rules into
`season.rules`; every week of that Season scores with them, so changing a
vote never re-scores the past. (Seasons scheduled when plans carried a
bonus and penalty still hold those numbers; they are ignored.)

## 4. A week decides a matchup

A Round is one week (Monday to Monday in the Crate's time zone). Each side
of a matchup scores the logs its Peach **shared with the Crate** and
**started** in that week, less anything the Crate struck (§5). The round
stays open for `loggingGraceHours` after the week ends for late logs and
dispute votes, then `closeRound` stores the result.
Results are final: logging, editing or striking anything after that
changes nothing.

Bots (DECISIONS.md #41) score the same way: their finished workouts are
logs shared with the Crate.

A bye records points-for only. Standings sort by win percentage (ties count
half), then wins, then point differential, then points for.

## 5. Disputes

Any member can dispute one exercise of a crate-mate's shared workout, or
its session time, while that week is still open. Members vote **strike** or
**keep** (the opener's vote is strike); the workout's owner counts as keep.

```
struck once  strikes > members / 2
kept once    a strike majority is no longer possible
```

Members are the Crate's current active members. A struck exercise stops
scoring in that Crate (a struck session time counts as zero, so active
minutes come from timed sets only); other Crates are unaffected. A dispute
is about the numbers as they were when it was raised: if the owner edits
them, it no longer applies. Disputes still open when the week closes change
nothing.

## 6. Plausibility

Logging is on the honour system, but raw totals make typos decisive, so
`implausibility(entry)` rejects sets with negative numbers, more than 1,000
reps, more than 500 kg, more than 6 hours, more distance than one set can
cover (100 km on foot, 400 km riding, 50 km swimming or rowing, 10 km of
untracked distance), or an average speed faster than humanly possible for
that kind of travel. Session time is capped at 10 hours.
