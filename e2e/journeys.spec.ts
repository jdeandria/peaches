import { expect, Page, test } from '@playwright/test';

/**
 * The core user journeys, end to end against the production build.
 * The clock is pinned to a Monday morning so the seeded demo is the same on
 * every run (the demo is always mid-season, in its third week).
 */
const FIXED_NOW = new Date('2026-10-12T09:00:00Z');

async function openApp(page: Page, path = '/'): Promise<void> {
  await page.clock.install({ time: FIXED_NOW });
  await page.goto(path);
}

/** Bottom bar on phones, rail on desktop: both are links in the main nav. */
function nav(page: Page, name: string) {
  return page.getByRole('navigation').getByRole('link', { name });
}

/** Adds an exercise to the day shown: `search`'s first match in the picker. */
async function addExercise(page: Page, search: string, match: RegExp): Promise<void> {
  await page.getByRole('button', { name: 'Add exercise' }).click();
  const picker = page.getByRole('dialog');
  await expect(picker.getByRole('heading', { name: 'Add an exercise' })).toBeVisible();
  await picker.getByRole('searchbox').fill(search);
  await picker.getByRole('button', { name: match }).first().click();
  await expect(picker).toBeHidden();
}

/** Types `value` into a dial of the set open on the timeline: tap it, type, Enter. */
async function dialTo(page: Page, label: string, value: string) {
  await page.getByRole('slider', { name: label }).click();
  const entry = page.getByRole('textbox', { name: label });
  await entry.fill(value);
  await entry.press('Enter');
}

test('core journey: log the day a set at a time, see it score', async ({ page }) => {
  await openApp(page);
  await expect(page.getByRole('heading', { name: 'Workout', level: 1 })).toBeVisible();
  // One screen: the days across the top, today picked, and its timeline.
  const today = page.getByRole('radio', { name: /^Monday, October 12, today/ });
  await expect(today).toBeChecked();
  await expect(today).toBeInViewport();
  await expect(page.getByRole('heading', { name: 'Today' })).toBeVisible();
  const timeline = page.getByRole('list', { name: 'Exercises, in order' });
  // What was logged this morning is on it, each exercise with when it started.
  await expect(timeline.getByRole('heading', { name: 'Goblet Squat' })).toBeVisible();
  await expect(
    page.getByRole('button', { name: 'Goblet Squat, started 7:00 AM: change the time' }),
  ).toBeVisible();
  await expect(page.getByText('3 exercises · 9 sets · 60 min')).toBeVisible();
  // Nothing to start or finish, and nothing open until it's asked for.
  await expect(page.getByRole('timer')).toHaveCount(0);
  await expect(page.getByRole('button', { name: /Start workout|Finish|Discard/ })).toHaveCount(0);
  await expect(page.getByRole('slider')).toHaveCount(0);

  // Add an exercise and its first set is open on the timeline, under it:
  // its numbers on the dials, one tap, and it's logged.
  await addExercise(page, 'run', /^Run\b/);
  await expect(timeline.getByRole('heading', { name: 'Run' })).toBeVisible();
  const open = timeline.getByRole('group', { name: 'Run, set 1' });
  await expect(open.getByRole('slider')).toHaveCount(2);
  await dialTo(page, 'Distance in km', '5');
  await dialTo(page, 'Time in minutes', '27:30');
  await open.getByRole('button', { name: 'Log set 1' }).click();
  await expect(page.getByRole('button', { name: 'Edit set 1: 5.0 km in 27:30 min' })).toBeVisible();
  // It's part of the day at once.
  await expect(page.getByText('4 exercises · 10 sets')).toBeVisible();
  // The timeline ends with how long since the last set.
  await expect(
    page.getByRole('listitem').filter({ hasText: /^\s*Resting · \d+:\d\d\s*$/ }),
  ).toBeVisible();

  // A second exercise, a couple of sets; the numbers carry over.
  await addExercise(page, 'push up', /^Push Up\b/);
  await dialTo(page, 'Reps', '12');
  await page.getByRole('button', { name: 'Log set 1' }).click();
  await page.getByRole('button', { name: 'Log set 2' }).click();
  await expect(page.getByRole('button', { name: /^Edit set \d: 12 reps$/ })).toHaveCount(2);

  // Fix the second: tap it and it opens where it is, the only set open;
  // turn its dial down a rep, save.
  await page.getByRole('button', { name: 'Edit set 2: 12 reps' }).click();
  const editing = timeline.getByRole('group', { name: 'Push Up, editing set 2' });
  await expect(editing).toBeVisible();
  await expect(page.getByRole('slider')).toHaveCount(1);
  await expect(page.getByRole('button', { name: 'Log set 3' })).toHaveCount(0);
  await editing.getByRole('slider', { name: 'Reps' }).press('ArrowDown');
  await expect(editing.getByRole('slider', { name: 'Reps' })).toHaveAttribute(
    'aria-valuetext',
    '11 reps',
  );
  await editing.getByRole('button', { name: 'Save set' }).click();
  await expect(page.getByRole('button', { name: 'Edit set 2: 11 reps' })).toBeVisible();
  await expect(timeline.getByRole('group', { name: 'Push Up, set 3' })).toBeVisible();
  // And one too many comes off, with a way back.
  await page.getByRole('button', { name: 'Log set 3' }).click();
  await page.getByRole('button', { name: 'Edit set 3: 11 reps' }).click();
  await page.getByRole('button', { name: 'Remove set 3', exact: true }).click();
  await expect(page.getByText('Removed set 3 of Push Up.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Edit set 3: 11 reps' })).toHaveCount(0);

  // An exercise is timed from when it was added. The push ups were before
  // the run, in fact: tap the time, correct it, and they change places.
  const exercises = timeline.getByRole('heading', { level: 3 });
  await expect(exercises).toHaveText([
    'Goblet Squat',
    'Dumbbell Bench Press',
    'Forearm Plank',
    'Run',
    'Push Up',
  ]);
  await page.getByRole('button', { name: 'Push Up, started 9:00 AM: change the time' }).click();
  const time = page.getByRole('dialog');
  await expect(time.getByRole('heading', { name: 'Push Up' })).toBeVisible();
  await time.getByLabel('Started at').fill('08:30');
  await time.getByRole('button', { name: 'Save' }).click();
  await expect(
    page.getByRole('button', { name: 'Push Up, started 8:30 AM: change the time' }),
  ).toBeVisible();
  await expect(exercises).toHaveText([
    'Goblet Squat',
    'Dumbbell Bench Press',
    'Forearm Plank',
    'Push Up',
    'Run',
  ]);

  // Any other day is a tap on the strip away, and is logged the same way.
  await page.getByRole('radio', { name: /^Sunday, October 11/ }).click();
  await expect(page.getByRole('heading', { name: 'Yesterday' })).toBeVisible();
  await expect(page.getByText('Sunday, October 11 · Nothing logged')).toBeVisible();
  await addExercise(page, 'goblet', /^Goblet Squat\b/);
  await page.getByRole('button', { name: 'Log set 1' }).click();
  await expect(page.getByText('Sunday, October 11 · 1 exercise · 1 set')).toBeVisible();
  await expect(
    page.getByRole('radio', { name: /^Sunday, October 11, workout logged/ }),
  ).toBeChecked();
  await today.click();
  await expect(page.getByText('5 exercises · 12 sets')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Edit set 2: 11 reps' })).toBeVisible();

  // The day's log is in History with the rest, worth its points.
  await nav(page, 'You').click();
  await page.getByRole('radio', { name: 'History' }).click();
  await page.locator('a[href^="/log/"]').first().click();
  await expect(page.getByRole('heading', { name: 'Mon, Oct 12', level: 1 })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Edit set 2: 11 reps' })).toBeVisible();

  // It counts in this week's matchup.
  await nav(page, 'Crates').click();
  await expect(page.getByRole('heading', { name: 'Weekend Warriors', level: 1 })).toBeVisible();
  await page.getByRole('link', { name: /View matchup/ }).click();
  await expect(page.getByRole('heading', { name: 'You vs Cho' })).toBeVisible();
  await expect(page.getByText('Ends in 6 d')).toBeVisible();
  await expect(page.getByText('1 workout', { exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Points by category' })).toBeVisible();

  // Vote on the Crate's rules.
  await nav(page, 'Crates').click();
  await expect(page.getByText('Autumn Kick-off')).toBeVisible();
  await expect(page.getByRole('columnheader', { name: 'W-L-T' })).toBeVisible();
  await page.getByRole('link', { name: /What each workout is worth/ }).click();
  await page.getByRole('button', { name: 'Even split' }).click();
  await page.getByRole('button', { name: 'Cast my vote' }).click();
  await expect(page.getByText('Vote saved. It counts from the next Season.')).toBeVisible();
});

test('make up an exercise and log it; crate-mates see it came from you', async ({ page }) => {
  await openApp(page);
  await page.getByRole('button', { name: 'Add exercise' }).click();
  const picker = page.getByRole('dialog');
  await picker.getByRole('searchbox').fill('Rucking');
  await picker.getByRole('button', { name: /Create “Rucking”/ }).click();
  await picker.getByRole('button', { name: /Reps with weight/ }).click();
  await expect(page.getByRole('list', { name: 'Exercises, in order' })).toContainText('Rucking');
  for (let set = 1; set <= 3; set++) {
    await page.getByRole('button', { name: `Log set ${set}` }).click();
  }
  await expect(page.getByRole('button', { name: /^Edit set 3/ }).last()).toBeVisible();

  // Shared as it's logged: nothing to finish first.
  await nav(page, 'Crates').click();
  await page.getByRole('radio', { name: 'Activity' }).click();
  const rucking = page.locator('.exercises pch-list-row', { hasText: 'Rucking' });
  await expect(rucking).toContainText('From you');
});

test('a day’s only set takes the day with it, and Undo brings it back', async ({ page }) => {
  // The address keeps the day shown.
  await openApp(page, '/?day=2026-10-11');
  await expect(page.getByRole('radio', { name: /^Sunday, October 11/ })).toBeChecked();
  await expect(page.getByText('Sunday, October 11 · Nothing logged')).toBeVisible();
  await addExercise(page, 'push up', /^Push Up\b/);
  // Picked, but not done: closing its set leaves the day as it was.
  await page.getByRole('button', { name: 'Close' }).click();
  await expect(page.getByText('Sunday, October 11 · Nothing logged')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Push Up' })).toHaveCount(0);

  await addExercise(page, 'push up', /^Push Up\b/);
  await page.getByRole('button', { name: 'Log set 1' }).click();
  await expect(page.getByText('Sunday, October 11 · 1 exercise · 1 set')).toBeVisible();
  // Not logged as it happened: nothing says how long ago.
  await expect(page.getByRole('listitem').filter({ hasText: /Resting/ })).toHaveCount(0);

  await page.getByRole('button', { name: /^Edit set 1/ }).click();
  await page.getByRole('button', { name: 'Remove set 1', exact: true }).click();
  await expect(page.getByText('Removed set 1 of Push Up.')).toBeVisible();
  await expect(page.getByText('Sunday, October 11 · Nothing logged')).toBeVisible();
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(page.getByText('Sunday, October 11 · 1 exercise · 1 set')).toBeVisible();
  await expect(page.getByRole('button', { name: /^Edit set 1/ })).toBeVisible();
});

test('the exercise picker only scrolls up and down', async ({ page }) => {
  await openApp(page);
  await page.getByRole('button', { name: 'Add exercise' }).click();
  const picker = page.getByRole('dialog');
  const results = picker.locator('.results');
  await expect(results.getByRole('button').first()).toBeVisible();
  expect(await results.evaluate((e) => e.scrollWidth - e.clientWidth)).toBe(0);
  await picker.getByRole('searchbox').fill('w'.repeat(80));
  await expect(picker.getByRole('button', { name: /Create/ })).toBeVisible();
  expect(await results.evaluate((e) => e.scrollWidth - e.clientWidth)).toBe(0);
});

test('dispute a crate-mate’s numbers and vote on them', async ({ page }) => {
  await openApp(page, '/crates');
  await expect(page.getByRole('heading', { name: 'Weekend Warriors', level: 1 })).toBeVisible();
  // Ben disputed one of Ada's workouts; it needs my vote.
  await expect(page.getByRole('heading', { name: 'Your vote needed' })).toBeVisible();
  await page.locator('a.dispute-link').first().click();
  await expect(page.getByRole('heading', { name: 'Ada’s workout' })).toBeVisible();
  await expect(page.getByText('1 of 3 votes to strike')).toBeVisible();
  await page.getByRole('button', { name: 'Strike' }).click();
  await expect(page.getByText('2 of 3 votes to strike')).toBeVisible();
  // And raise one of my own about the session time.
  await page.getByRole('button', { name: 'Dispute Session time' }).click();
  // It can't be withdrawn, so it asks first.
  const confirm = page.getByRole('dialog');
  await expect(confirm.getByRole('heading', { name: 'Dispute Session time?' })).toBeVisible();
  await confirm.getByRole('button', { name: 'Dispute' }).click();
  await expect(page.getByText('Disputed. Your crate-mates can now vote.')).toBeVisible();
});

test('a workout in History: its time, and a set after the fact', async ({ page }) => {
  await openApp(page);
  await nav(page, 'You').click();
  await page.getByRole('radio', { name: 'History' }).click();
  await page.locator('a[href^="/log/"]').first().click();
  await page.getByRole('button', { name: 'Edit details' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Session time').fill('75');
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText('Workout updated.')).toBeVisible();
  await expect(page.getByText('1:15:00')).toBeVisible();

  // Nothing is being edited until a set is tapped.
  await expect(page.getByRole('button', { name: 'Save set' })).toHaveCount(0);
  await page
    .getByRole('button', { name: /^Edit set 1:/ })
    .first()
    .click();
  await expect(page.getByText('Editing set 1')).toBeVisible();
  await page.getByRole('slider').first().press('ArrowUp');
  await page.getByRole('button', { name: 'Save set' }).click();
  await expect(page.getByRole('button', { name: 'Save set' })).toHaveCount(0);
  await expect(page.getByRole('slider')).toHaveCount(0);
});

test('You shows the seeded Peach and switches units', async ({ page }) => {
  await openApp(page);
  await nav(page, 'You').click();
  await expect(page.getByRole('heading', { name: 'You', level: 1 })).toBeVisible();
  await expect(page.getByText('2 Crates')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Workouts per week' })).toBeVisible();

  await page.getByRole('radio', { name: 'Settings' }).click();
  const imperial = page.getByRole('radio', { name: 'Imperial' });
  await imperial.click();
  await expect(imperial).toHaveAttribute('aria-checked', 'true');
});

test('creating a crate opens its detail page', async ({ page }) => {
  await openApp(page, '/crates');
  // The Crate's name is the way to another one, or a new one.
  await page.getByRole('button', { name: /switch Crate/ }).click();
  await page.getByRole('button', { name: /Create a Crate/ }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Name').fill('Garage Gym');
  await dialog.getByRole('button', { name: 'Create' }).click();
  await expect(page.getByRole('heading', { name: 'Garage Gym', level: 1 })).toBeVisible();
  await expect(page.getByText(/No Season yet, so no matchup this week/)).toBeVisible();
  // Inviting is with the Peaches.
  await page.getByRole('radio', { name: 'Peaches' }).click();
  await expect(page.getByText(/Code [A-Z0-9]{6}/)).toBeVisible();
  await page.getByRole('radio', { name: 'Season' }).click();

  // The owner starts the first Season.
  await page.getByRole('button', { name: 'Season' }).click();
  const season = page.getByRole('dialog');
  await season.getByLabel('Name').fill('Block 1');
  await season.getByRole('radio', { name: /This week/ }).click();
  await season.getByRole('button', { name: 'Start' }).click();
  await expect(page.getByText(/^Block 1/)).toBeVisible();
  await expect(page.getByRole('link', { name: 'Week 1 · Oct 12 – 18' })).toBeVisible();
});

test('alone in a Crate, add bots and play a Season against them', async ({ page }) => {
  await openApp(page, '/crates');
  await page.getByRole('button', { name: /switch Crate/ }).click();
  await page.getByRole('button', { name: /Create a Crate/ }).click();
  let dialog = page.getByRole('dialog');
  await dialog.getByLabel('Name').fill('Solo Squad');
  await dialog.getByRole('button', { name: 'Create' }).click();
  await expect(page.getByRole('heading', { name: 'Solo Squad', level: 1 })).toBeVisible();

  // Bots are with the Peaches: the next free name, a level and a style.
  await page.getByRole('radio', { name: 'Peaches' }).click();
  await page.getByRole('button', { name: /Add a bot/ }).click();
  dialog = page.getByRole('dialog');
  await expect(dialog.getByLabel('Name')).toHaveValue('Sprocket');
  await dialog.getByRole('radio', { name: 'Strong' }).click();
  await dialog.getByRole('radio', { name: 'Runner' }).click();
  await dialog.getByRole('button', { name: 'Add' }).click();
  await expect(page.getByText('Bot · Strong runner')).toBeVisible();

  // The Season plays them: next week, I'm up against Sprocket.
  await page.getByRole('radio', { name: 'Season' }).click();
  await page.getByRole('button', { name: 'Season' }).click();
  dialog = page.getByRole('dialog');
  await expect(dialog.getByText(/only Peach here/)).toBeHidden();
  await dialog.getByRole('button', { name: 'Start' }).click();
  await expect(page.getByRole('rowheader', { name: 'Sprocket' })).toBeVisible();
  await expect(page.getByText(/vs Sprocket/).first()).toBeVisible();
});

test('edit a Season, then delete its Crate', async ({ page }) => {
  await openApp(page, '/crates');
  await page.getByRole('button', { name: /switch Crate/ }).click();
  await page.getByRole('button', { name: 'Lunch Break Lifters' }).click();
  await page.getByRole('button', { name: 'Edit Season' }).click();
  let dialog = page.getByRole('dialog');
  await dialog.getByLabel('Name').fill('Autumn Block');
  await dialog.getByRole('radio', { name: 'This week' }).click();
  await dialog.getByRole('slider').fill('2');
  await expect(dialog.getByText('Mon, Oct 12 – Sun, Oct 25')).toBeVisible();
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText('Autumn Block · Week 1 of 2')).toBeVisible();

  await page.getByRole('radio', { name: 'Peaches' }).click();
  await page.getByRole('button', { name: 'Delete Crate' }).click();
  dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: 'Delete' }).click();
  // The Crates tab moves on to the Crate that's left.
  await expect(page.getByRole('heading', { name: 'Weekend Warriors', level: 1 })).toBeVisible();
});

test('reset a Season, then delete it', async ({ page }) => {
  await openApp(page, '/crates');
  await page.getByRole('button', { name: /switch Crate/ }).click();
  await page.getByRole('button', { name: 'Lunch Break Lifters' }).click();
  await page.getByRole('button', { name: 'Edit Season' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Reset Season' }).click();
  const reset = page.getByRole('dialog', { name: 'Reset Season' });
  await reset.getByRole('radio', { name: 'This week' }).click();
  await reset.getByRole('button', { name: 'Reset' }).click();
  await expect(page.getByText('Strength Block 1 · Week 1 of 4')).toBeVisible();

  await page.getByRole('button', { name: 'Edit Season' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Delete Season' }).click();
  await page
    .getByRole('dialog', { name: 'Delete Strength Block 1?' })
    .getByRole('button', { name: 'Delete' })
    .click();
  await expect(page.getByText(/No Season yet/)).toBeVisible();
});

test('joining with a bad invite code shows an error', async ({ page }) => {
  await openApp(page, '/crates');
  await page.getByRole('button', { name: /switch Crate/ }).click();
  await page.getByRole('button', { name: /Join with invite code/ }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Invite code').fill('NOPE');
  await dialog.getByRole('button', { name: 'Join' }).click();
  await expect(page.getByText('No Crate matches that invite code.')).toBeVisible();
});

test('signs out from You → Settings, and back in', async ({ page }) => {
  await openApp(page, '/you?view=settings');
  await page.getByRole('button', { name: /Sign out/ }).click();
  await expect(page).toHaveURL(/\/sign-in/);
  await page.getByRole('button', { name: 'Continue with Google' }).click();
  await expect(page.getByRole('heading', { name: 'Workout', level: 1 })).toBeVisible();
});

test('signed-out demo signs in from the sign-in page', async ({ page }) => {
  await openApp(page, '/?demo=signed-out');
  await expect(page).toHaveURL(/\/sign-in/);
  // Signing in happens on the splash, dedication and all.
  const splash = page.locator('pch-splash');
  await expect(splash.getByRole('heading', { name: 'Peaches', level: 1 })).toBeVisible();
  await expect(splash.getByText('Stevie')).toBeVisible();
  await page.getByRole('button', { name: 'Continue with Google' }).click();
  await expect(page.getByRole('heading', { name: 'Workout', level: 1 })).toBeVisible();
});

test('offers to install where the browser has no install prompt (iPhone)', async ({ browser }) => {
  const context = await browser.newContext({
    userAgent:
      'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1',
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    timezoneId: 'UTC',
    locale: 'en-US',
  });
  const page = await context.newPage();
  await openApp(page, '/?demo=signed-out');

  // On the sign-in screen: Safari cannot be asked to install, so we say how.
  await page.getByRole('button', { name: 'Install app' }).click();
  const guide = page.getByRole('dialog', { name: 'Install Peaches' });
  await expect(guide.getByRole('listitem')).toHaveText([
    /Tap Share, in the toolbar or under •••/,
    /Scroll down and tap Add to Home Screen/,
    /Tap Add/,
  ]);
  await guide.getByRole('button', { name: 'Got it' }).click();

  // Once in the app it is suggested one time, and stays in Settings.
  await page.getByRole('button', { name: 'Continue with Google' }).click();
  await expect(page.getByRole('heading', { name: 'Workout', level: 1 })).toBeVisible();
  await expect(page.getByText('Install Peaches to open it like any other app.')).toBeVisible();
  await page.goto('/you?view=settings');
  await expect(page.getByRole('button', { name: /Install app/ })).toBeVisible();
  await expect(page.getByText('Install Peaches to open it like any other app.')).toBeHidden();
  await context.close();
});

test('deep links work on a fresh load, old tabs included', async ({ page }) => {
  await openApp(page, '/you?view=settings');
  await expect(page.getByRole('heading', { name: 'You', level: 1 })).toBeVisible();
  await page.goto('/profile');
  await expect(page).toHaveURL(/\/you$/);
  await page.goto('/compete');
  await expect(page.getByRole('heading', { name: 'Weekend Warriors', level: 1 })).toBeVisible();
  // The Plan tab is the Workout tab now.
  await page.goto('/plan');
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByRole('heading', { name: 'Workout', level: 1 })).toBeVisible();
});

test.describe('progressive web app', () => {
  test('is installable and keeps working offline', async ({ page, context, browserName }) => {
    test.skip(browserName !== 'chromium', 'service worker checks run in Chromium');
    await page.goto('/');
    await expect(page.getByRole('heading', { name: 'Workout', level: 1 })).toBeVisible();

    const manifest = await page.evaluate(async () => {
      const href = document.querySelector('link[rel=manifest]')?.getAttribute('href');
      return href ? (await fetch(href)).json() : null;
    });
    expect(manifest?.name).toBe('Peaches');
    expect(manifest?.display).toBe('standalone');

    // The Angular service worker registers once the app is stable, then
    // caches the app shell and lazy pages.
    await page.evaluate(() => navigator.serviceWorker.ready);
    // The first visit is not controlled; a reload is.
    await page.reload();
    await expect
      .poll(() => page.evaluate(() => !!navigator.serviceWorker.controller), { timeout: 30_000 })
      .toBe(true);

    await context.setOffline(true);
    await page.reload();
    await expect(page.getByRole('heading', { name: 'Workout', level: 1 })).toBeVisible();
    await nav(page, 'You').click();
    await expect(page.getByRole('heading', { name: 'You', level: 1 })).toBeVisible();
  });
});

test('every icon renders as a glyph from the subset font', async ({ page }) => {
  // A name missing from src/assets/fonts/icons.json falls back to its text
  // ("inventory_2"), which is far wider than one glyph.
  const pages = ['/', '/you', '/you?view=history', '/you?view=settings'];
  await openApp(page, '/crates');
  await page.getByRole('link', { name: /View matchup/ }).click();
  await expect(page.getByRole('heading', { name: 'Points by category' })).toBeVisible();
  const check = async (where: string) => {
    await page.evaluate(() => document.fonts.ready);
    // A chevron turning mid-transition measures wider than it is.
    await page.evaluate(() =>
      Promise.all(
        document
          .getAnimations()
          .filter((a) => a.effect?.getComputedTiming().endTime !== Infinity)
          .map((a) => a.finished.catch(() => undefined)),
      ),
    );
    const wide = await page.evaluate(() =>
      [...document.querySelectorAll('.material-symbols-rounded')]
        .filter((el) => (el as HTMLElement).offsetParent !== null)
        // A glyph's text is about as wide as its font size; a name spelled out
        // is several times that, whatever box the icon sits in.
        .filter((el) => {
          const text = document.createRange();
          text.selectNodeContents(el);
          return (
            text.getBoundingClientRect().width > 1.5 * parseFloat(getComputedStyle(el).fontSize)
          );
        })
        .map((el) => el.textContent?.trim()),
    );
    expect(wide, `icons rendered as text on ${where}`).toEqual([]);
  };
  await check('matchup');
  await page.goto('/crates');
  await expect(page.getByRole('heading', { name: 'Your vote needed' })).toBeVisible();
  await check('crate');
  await page.locator('a.dispute-link').first().click();
  await expect(page.getByRole('heading', { name: 'Ada’s workout' })).toBeVisible();
  await check('workout');
  for (const path of pages) {
    await page.goto(path);
    await expect(page.locator('h1').first()).toBeVisible();
    await check(path);
  }
  // The day's timeline with a set open, one being changed, and an exercise's time.
  await page.goto('/');
  await addExercise(page, 'push up', /^Push Up\b/);
  await page.getByRole('button', { name: 'Log set 1' }).click();
  await expect(page.getByRole('button', { name: 'Log set 2' })).toBeVisible();
  await check('a set open on the timeline');
  await page.getByRole('button', { name: /^Edit set 1: \d+ reps/ }).click();
  await expect(page.getByText('Editing set 1')).toBeVisible();
  await check('a set being changed');
  await page.getByRole('button', { name: /^Push Up, started/ }).click();
  await expect(page.getByRole('dialog').getByLabel('Started at')).toBeVisible();
  await check('an exercise’s time');
});
