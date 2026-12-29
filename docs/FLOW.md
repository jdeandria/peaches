# User flow

How Peaches is laid out: which tab holds what, and the paths through it.
DECISIONS.md #34 and #44 have the why in short.

## The idea

You train, and you write it down as you go. The first tab is the workout
you're doing: one session, logged a set at a time onto a timeline. There
is nothing to set up first and nothing to plan: pick an exercise, do a
set, tap. Anything on the timeline can be changed or taken off with a tap,
during the workout or long after. In a Crate, what you log is your score
for the week's matchup (SCORING.md).

## The tabs

| Tab         | Path      | It's for                                   | Also lit on                |
| ----------- | --------- | ------------------------------------------ | -------------------------- |
| **Workout** | `/`       | The workout you're doing, set by set       | `/log/:id`                 |
| **Crates**  | `/crates` | Crate stats: matchups, standings, activity | `/crates/*`, `/matchups/*` |
| **You**     | `/you`    | Your history, stats, settings              |                            |

Workout is the home tab. Every screen orders its content the same way:
first what needs you, then what's live, then what's next, then what's done.

Every screen is also laid out the same way (DECISIONS.md #39): a header
(the title and one line of context), at most one view switcher right under
it, at most one highlighted card for what's live, then sections of the
same list cards, and at most one button pinned at the bottom on screens
that edit. A matchup is the same card wherever it shows. There is one way
to do each thing: tap a row to open it, swipe it left to remove it, drag
it to reorder, and use the tab bar to get to a tab.

Old paths still land somewhere sensible: `/compete` goes to `/crates`,
`/profile` to `/you`, `/matchups/:id/lineup` to the matchup, and `/plan`
and `/log` to the Workout tab.

### Workout `/`

One screen, in one of two states.

**Nothing under way.** The date under the title, then:

1. **Ready when you are**, with **Start workout**. It opens the exercise
   picker ("First exercise"); the workout begins when you pick one, so
   there is never an empty workout to tidy up.
2. **This week**: workouts, sets and active time so far, as stat tiles.
3. **Recent**: your last three workouts, each opening its page, and **All
   workouts** (You → History).

**A workout under way.** The header carries the session clock, **Discard
workout** (at once, with Undo) and **Finish** (once there's a set). Under
it, the timeline, and nothing else: every set is entered and changed on
the timeline, where it sits.

- **The timeline** is the workout in the order you did it: each exercise
  with the time it started and what you did last time, then its sets, one
  row each ("5 × 100 kg", "1:30", "5.0 km in 27:30 min") with the rest
  taken before it. It ends with "now": ready for the first set, or how
  long you've been resting since the last.
- **The open set.** One set is open at a time, and it's the next set of
  the exercise you're on: under that exercise's sets, its numbers on dials
  (reps × weight, minutes : seconds, distance in time; swipe a dial to
  turn it, tap it to type, last time's value marked on its rim) and one
  button, **Log set N**. The dials start from the set before, or from last
  time's first set, and stay where they are, so repeating a set is one
  tap. The set becomes a row and the next one opens under it. The page
  scrolls to keep the open set in view.
- **Change a set**: tap it. It opens where it is ("Editing set 2"), its
  numbers on the same dials, with **Save set**, **Remove set** and a way
  out that changes nothing; the next set waits behind **Add set**
  meanwhile. A changed set keeps the time it was done.
- **Remove a set**: from the set while it's open, by swiping its row
  left, or with the row's ✕ (mouse and keyboard). At once, with Undo,
  which puts it back where it was.
- **Another exercise**: **Add exercise** under the timeline opens the
  picker (your recent exercises with what you did last time, exercises
  your crate-mates log, then the whole catalog; a name that matches
  nothing can be created on the spot). Its first set opens.
- **Back to an earlier exercise**: **Add set** under its sets opens its
  next set there instead.
- **Remove an exercise**, sets and all: the bin beside its name, with Undo.

The session clock runs while the Workout tab is open and pauses when you
leave it, so a workout picked back up hours later hasn't been "going" all
that time; the workout itself is dated from its first set. A workout under
way is kept until you finish or discard it: every tab switch, reload or
day later it's still there.

**Finish** shares the workout with your Crates (exercises with no sets are
left out) and opens it as a finished workout.

### A finished workout `/log/:id`

From Recent on the Workout tab, You → History, or a matchup. Stat tiles
(session time, sets and the totals that score), what it earned in each
Crate, then the same timeline. It's still editable the same way: tap a set
to change it, **Add set**, **Add exercise**, swipe or ✕ to remove, each
with Undo (a workout keeps at least one set). Sets added afterwards have
no time of day. **Edit details** (when, how long, notes) and **Delete
workout** are in the top bar. A crate-mate's workout opens read-only at
`/crates/:id/logs/:logId`, where its numbers can be disputed.

### Crates `/crates` → a Crate `/crates/:id`

`/crates` opens the Crate you looked at last (or the first with a Season
on); with none, it offers Create and Join. A Crate has no back button: its
name is the headline, and tapping it opens **Your Crates**, a sheet to
switch to another, **Create a Crate** or **Join with invite code**. The
subtitle is the Season and its week ("Autumn Kick-off · Week 3 of 6"), and
**Season | Activity | Peaches** sits right under it (kept in `?view=`).

- **Season**: disputes waiting for your vote; **This week**, your matchup
  card (or why there isn't one); **Standings**; **Weeks**, each with your
  opponent and result ("vs Ada · Won 207.2–79.3"); and **Rules**, the
  vote on what each workout is worth. Owners and admins **Edit Season**
  beside Weeks: its name, its length (down to the weeks that have
  started) and, until it starts, its first week. The owner can also
  **Reset Season** there (results go; it's scheduled again with everyone
  here now) or **Delete Season**.
- **Activity**: recent workouts and every exercise members have logged.
- **Peaches**: the Crate's description, the **invite code** (tap to share
  or copy), the members, and **Bots**. Owners and admins **Add a bot**
  (a name, how hard it trains and what it likes; up to 7) and swipe one
  left to remove it, with Undo. A bot plays from the next Season, and its
  workouts show in Activity like anyone's (its numbers can't be disputed).
  At the end, its owner can **Delete Crate**, for everyone, after
  confirming.

The **matchup** card shows each side's points and workouts so far, when the
week ends, and the line that matters ("12.5 behind Cho"). The matchup page
leads with the same card (not a link there), then points by category,
disputes, and both sides' workouts.

### You `/you`

Your name, with how many Crates you're in under it, then **Stats |
History | Settings** (kept in `?view=`).

- **Stats**: this week's workouts, sets, active minutes and totals, as
  the same stat tiles a workout's summary uses; workouts per week; and
  records (heaviest lifts, longest run, ride and swim, most reps in a
  set).
- **History**: every workout, grouped by week, ten at a time, with the one
  under way (if any) first: it opens on the Workout tab. Tap to open,
  swipe left to delete with Undo.
- **Settings**: units; **Account**, with **Sign out** (back to the sign-in
  screen; in the demo, Continue with Google signs back in); **App**:
  install, version.

**Installing.** In a browser tab, Peaches offers to install itself wherever
the browser can: **Install app** in the corner of the sign-in screen and in
Settings, and one suggestion (a snackbar) the first time you are in the app.
Chrome, Edge and other Chromium browsers show their own install prompt;
Safari, every browser on iPhone and iPad, and Firefox on Android have none,
so there it shows the three steps to their "Add to Home Screen" (or "Add to
Dock") command. Nothing is offered once installed, or where the browser
cannot install (Firefox on desktop).

## Paths

- **Log a workout**: Workout → Start workout → pick an exercise → Log
  set, and again → Add exercise → … → Finish.
- **Fix a set you just logged**: tap it on the timeline → change it → Save
  set.
- **Pick a workout back up**: Workout (it's still there).
- **Fix an old workout**: Workout → Recent (or You → History) → tap it →
  tap a set.
- **Check the score**: Crates → This week → tap the matchup card.
- **Vote on the rules**: Crates → Season → Rules.
- **Switch Crates**: Crates → tap the Crate's name.
- **Invite someone**: Crates → Peaches → Code.
- **Play without friends**: Crates → Peaches → Add a bot (a few), then
  Season.
- **Change, reset or delete a Season**: Crates → Season → Edit Season.
- **Delete a Crate** you own: Crates → Peaches → Delete Crate.
- **Sign out**: You → Settings → Sign out.
