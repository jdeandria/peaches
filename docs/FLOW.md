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

One screen, a day at a time. There is nothing to start or finish: what
you log is saved, and shared with your Crates, as you log it.

- **The days** run across the top, a strip you scroll sideways, with
  today picked when the tab opens. Days with something logged carry a
  dot. Tap a day (or arrow along the strip) to see it; the address keeps
  it (`/?day=2026-10-09`).
- **The day**: "Today", "Yesterday" or the date, with what it holds
  (exercises · sets · minutes), then its timeline. A today with nothing
  on it asks **What's first?**
- **The timeline** is the day in the order you did it: each exercise
  with the time it started and what you did last time, then its sets, one
  row each ("5 × 100 kg", "1:30", "5.0 km in 27:30 min") with the rest
  taken before it. Today, for an hour after your last set, it ends with
  how long you've been resting.
- **Add exercise** under the timeline opens the picker (your recent
  exercises with what you did last time, exercises your crate-mates log,
  then the whole catalog; a name that matches nothing can be created on
  the spot). The exercise shows at the end with its first set open, and
  joins the day when that set is logged; **Close** puts it away instead.
- **The open set.** One set is open at a time, where it sits: under its
  exercise's sets, its numbers on dials (reps × weight, minutes : seconds,
  distance in time; swipe a dial to turn it, tap it to type, last time's
  value marked on its rim) and one button, **Log set N**. The dials start
  from the set before, or from last time's first set, and stay where they
  are, so repeating a set is one tap. The set becomes a row and the next
  one opens under it. The page scrolls to keep the open set in view. While
  you're at it (something logged today within the hour), the next set of
  the exercise you're on is open when you come back to the tab.
- **Another set of an earlier exercise**: **Add set** under its sets.
- **Change a set**: tap it. It opens where it is ("Editing set 2"), its
  numbers on the same dials, with **Save set**, **Remove set** and a way
  out that changes nothing. A changed set keeps the time it was done.
- **Remove a set**: from the set while it's open, by swiping its row
  left, or with the row's ✕ (mouse and keyboard). At once, with Undo,
  which puts it back where it was. **Remove an exercise**, sets and all:
  the bin beside its name, with Undo. A day's last set takes the day's
  log with it, and Undo brings it back.
- **When an exercise started**: it's timed from when you add it. Tap the
  time to correct it; the exercise moves to its place on the timeline.

Sets logged today are timed, which gives the rests between them and adds
up the day's active time (the time from one thing logged to the next;
a gap over an hour is a break and counts for nothing). Any other day is
logged the same way, to fill in what was missed: its exercises are put at
the current time of day, there to be corrected, and its sets aren't timed.

### A workout `/log/:id`

From You → History, or a matchup. Stat tiles (session time, sets and the
totals that score), what it earned in each Crate, then the same timeline,
editable the same way. **Edit details** (when, how long, notes) and
**Delete workout** are in the top bar. A crate-mate's workout opens
read-only at `/crates/:id/logs/:logId`, where its numbers can be disputed.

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
- **History**: every workout, grouped by week, ten at a time. Tap to
  open, swipe left to delete with Undo.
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

- **Log a workout**: Workout → Add exercise → pick one → Log set, and
  again → Add exercise → … That's all: there is nothing to finish.
- **Fix a set**: tap it on the timeline → change it → Save set.
- **Fix when an exercise was**: tap its time → Save.
- **Fix or fill in another day**: Workout → tap the day on the strip →
  tap a set, or Add exercise.
- **Check the score**: Crates → This week → tap the matchup card.
- **Vote on the rules**: Crates → Season → Rules.
- **Switch Crates**: Crates → tap the Crate's name.
- **Invite someone**: Crates → Peaches → Code.
- **Play without friends**: Crates → Peaches → Add a bot (a few), then
  Season.
- **Change, reset or delete a Season**: Crates → Season → Edit Season.
- **Delete a Crate** you own: Crates → Peaches → Delete Crate.
- **Sign out**: You → Settings → Sign out.
