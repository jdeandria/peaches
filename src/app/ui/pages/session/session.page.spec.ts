import { Component } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MatBottomSheet } from '@angular/material/bottom-sheet';
import { MATERIAL_ANIMATIONS } from '@angular/material/core';
import { MatDialog } from '@angular/material/dialog';
import { Router } from '@angular/router';

import { DEMO_PEACH_ID } from '../../../data/demo/demo-seeder';
import { loggableFromCatalog } from '../../../domain/exercises/loggable';
import { isSubmitted, setLog, WorkoutLog } from '../../../domain/models/workout-log';
import { AppState } from '../../../state/app-state';
import { CLOCK } from '../../../state/tokens';
import { FIXED_NOW, seededBackend, settle, TestBackend } from '../../../../testing/test-app';
import { Fmt } from '../../format';
import { SessionPage } from './session.page';

@Component({ template: '' })
class Blank {}

describe('SessionPage (the Workout tab)', () => {
  let backend: TestBackend;
  /** What the app's clock says; tests move it. */
  let now: Date;
  const later = (seconds: number) => (now = new Date(now.getTime() + seconds * 1000));

  beforeEach(async () => {
    localStorage.clear();
    now = FIXED_NOW;
    backend = await seededBackend({ routes: [{ path: '**', component: Blank }] });
    TestBed.configureTestingModule({
      providers: [
        ...backend.providers,
        { provide: CLOCK, useValue: () => now },
        { provide: MATERIAL_ANIMATIONS, useValue: { animationsDisabled: true } },
      ],
    });
  });

  afterEach(() => {
    TestBed.inject(MatBottomSheet).dismiss();
    TestBed.inject(MatDialog).closeAll();
  });

  async function render() {
    const f = TestBed.createComponent(SessionPage);
    await stable(f);
    return { f, el: f.nativeElement as HTMLElement };
  }

  async function stable(f: ComponentFixture<unknown>): Promise<void> {
    for (let i = 0; i < 5; i++) {
      await settle();
      TestBed.tick();
      await f.whenStable();
    }
  }

  const logging = () => backend.container.loggingService;
  const squat = () => loggableFromCatalog(backend.container.catalog.require('bb-back-squat'));
  const myLogs = () => backend.container.logs.forPeach(DEMO_PEACH_ID);
  /** What's logged on a day, earliest first. */
  const logsOn = async (iso: string) =>
    (await myLogs())
      .filter((l) => l.startedAt.toISOString().startsWith(iso))
      .sort((a, b) => a.startedAt.getTime() - b.startedAt.getTime());
  /** Today's log: the seeded morning session, and whatever a test adds to it. */
  const todays = async (): Promise<WorkoutLog> => (await logsOn('2026-10-12'))[0];
  const entry = async (name: string) =>
    (await todays()).entries.find((e) => e.exerciseName === name)!;
  /** Squat sets logged today as they happened, a minute apart, before the page opens. */
  async function squatted(...reps: number[]): Promise<void> {
    const log = await todays();
    for (const r of reps) {
      await logging().logSet(log.id, squat(), setLog({ reps: r, loadKg: 100, at: now }), now);
      later(60);
    }
    later(-60);
  }

  const text = (el: Element | null | undefined) => el?.textContent?.replace(/\s+/g, ' ').trim();
  const button = (root: ParentNode, name: string) =>
    Array.from(root.querySelectorAll<HTMLButtonElement>('button')).find(
      (b) => (b.getAttribute('aria-label') ?? text(b)) === name || text(b)?.endsWith(name),
    );
  const overlay = () => document.querySelector<HTMLElement>('.cdk-overlay-container')!;
  const press = (target: HTMLElement, key: string) =>
    target.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
  /** The open set, on the timeline. */
  const open = (el: HTMLElement) =>
    el.querySelector<HTMLElement>('pch-workout-timeline pch-set-editor');
  const dial = (el: HTMLElement, label: string) =>
    open(el)!.querySelector<HTMLElement>(`[role=slider][aria-label="${label}"]`)!;
  /** What a dial of the open set is on. */
  const on = (el: HTMLElement, label: string) => dial(el, label).getAttribute('aria-valuenow');
  /** Types a number into a dial of the open set. */
  const dialTo = async (
    f: ComponentFixture<unknown>,
    el: HTMLElement,
    label: string,
    v: string,
  ) => {
    press(dial(el, label), 'Enter');
    await stable(f);
    const input = open(el)!.querySelector<HTMLInputElement>(`input[aria-label="${label}"]`)!;
    input.value = v;
    press(input, 'Enter');
    await stable(f);
  };
  /** The exercise the open set is under. */
  const openIn = (el: HTMLElement) => text(open(el)?.closest('.block')?.querySelector('h3'));
  const which = (el: HTMLElement) => text(open(el)?.querySelector('.which'));
  /** Picks the top match for `search` in the open exercise picker. */
  const pick = async (f: ComponentFixture<unknown>, search: string) => {
    const input = overlay().querySelector<HTMLInputElement>('input[type=search]')!;
    input.value = search;
    input.dispatchEvent(new Event('input'));
    await stable(f);
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    await stable(f);
  };
  /** The day's timeline. */
  const day = (el: HTMLElement) => el.querySelector<HTMLElement>('pch-workout-timeline.day');
  /** Each exercise on it: its name, then its sets as they read. */
  const timeline = (el: HTMLElement) =>
    Array.from(day(el)?.querySelectorAll('.block') ?? []).map((b) => [
      text(b.querySelector('h3')),
      ...Array.from(b.querySelectorAll('.set .what')).map(text),
    ]);
  const names = (el: HTMLElement) => timeline(el).map(([name]) => name);
  /** The sets of one exercise on it. */
  const setsOf = (el: HTMLElement, name: string) =>
    timeline(el)
      .find(([n]) => n === name)
      ?.slice(1);
  /** When each exercise started, as its time button reads. */
  const times = (el: HTMLElement) =>
    Array.from(day(el)?.querySelectorAll('.block .time') ?? []).map(text);
  /** The days on the strip. */
  const days = (el: HTMLElement) =>
    Array.from(el.querySelectorAll<HTMLButtonElement>('pch-day-strip [role=radio]'));
  const dayNamed = (el: HTMLElement, name: string) =>
    days(el).find((d) => d.getAttribute('aria-label')!.startsWith(name))!;
  const picked = (el: HTMLElement) =>
    days(el)
      .filter((d) => d.getAttribute('aria-checked') === 'true')
      .map((d) => d.getAttribute('aria-label'));
  /** The day shown: its title, then what's under it. */
  const dayHead = (el: HTMLElement) =>
    [el.querySelector('.day-head h2'), el.querySelector('.day-head p')].map(text);
  const toasts = () =>
    vi.spyOn(TestBed.inject(AppState), 'toast').mockImplementation(() => undefined);

  it('opens on today: the strip of days, and today’s timeline', async () => {
    const { el } = await render();
    expect(text(el.querySelector('h1'))).toBe('Workout');
    // The strip runs up to today, which is picked without being asked.
    expect(days(el).at(-1)!.getAttribute('aria-label')).toBe(
      'Monday, October 12, today, workout logged',
    );
    expect(picked(el)).toEqual(['Monday, October 12, today, workout logged']);
    expect(text(days(el).at(-1))).toBe('Mon12');
    // A fortnight back at least, a month's name where it starts.
    expect(days(el).length).toBeGreaterThanOrEqual(14);
    expect(text(el.querySelector('pch-day-strip .month'))).toBe('Sep');
    // Days with something logged are marked; a day without says only its date.
    expect(dayNamed(el, 'Sunday, October 11').getAttribute('aria-label')).toBe(
      'Sunday, October 11',
    );
    expect(dayNamed(el, 'Sunday, October 11').querySelector('.mark.on')).toBeNull();
    expect(dayNamed(el, 'Friday, October 9').querySelector('.mark.on')).not.toBeNull();

    // Today's timeline: what was logged this morning, each exercise with when it started.
    const morning = await todays();
    expect(dayHead(el)).toEqual(['Today', 'Monday, October 12 · 3 exercises · 9 sets · 60 min']);
    expect(names(el)).toEqual(morning.entries.map((e) => e.exerciseName));
    expect(times(el)).toEqual(['7:00 AM', '7:08 AM', '7:16 AM']);
    expect(el.querySelectorAll('pch-workout-timeline')).toHaveLength(1);

    // There is nothing to start, finish or open: no clock, no summary card, and,
    // hours after the last of it, no set waiting.
    expect(el.querySelector('[role=timer]')).toBeNull();
    for (const gone of ['Start workout', 'Finish', 'Discard workout']) {
      expect(button(el, gone)).toBeUndefined();
    }
    expect(el.querySelector('a[href^="/log/"]')).toBeNull();
    expect(el.querySelector('pch-set-editor')).toBeNull();
    expect(el.querySelector('.now')).toBeNull();
    expect(button(el, 'Add exercise')).toBeDefined();
  });

  it('shows another day’s timeline when it’s picked, and today again', async () => {
    const { f, el } = await render();
    dayNamed(el, 'Friday, October 9').click();
    await stable(f);
    expect(picked(el)).toEqual(['Friday, October 9, workout logged']);
    const [friday] = await logsOn('2026-10-09');
    expect(dayHead(el)).toEqual([
      'Friday, October 9',
      [
        Fmt.count(friday.entries.length, 'exercise'),
        Fmt.count(
          friday.entries.reduce((n, e) => n + e.sets.length, 0),
          'set',
        ),
        `${friday.durationSeconds / 60} min`,
      ].join(' · '),
    ]);
    expect(names(el)).toEqual(friday.entries.map((e) => e.exerciseName));
    // The address keeps the day, so coming back to the tab lands on it.
    expect(TestBed.inject(Router).url).toBe('/?day=2026-10-09');

    // It's edited like today: a set opens where it is.
    day(el)!.querySelector<HTMLButtonElement>('.set button.open')!.click();
    await stable(f);
    expect(which(el)).toBe('Editing set 1');
    button(el, 'Cancel editing')!.click();
    await stable(f);
    expect(open(el)).toBeNull();

    // A day with nothing on it says so, and takes an exercise like any other.
    dayNamed(el, 'Sunday, October 11').click();
    await stable(f);
    expect(dayHead(el)).toEqual(['Yesterday', 'Sunday, October 11 · Nothing logged']);
    expect(day(el)).toBeNull();
    expect(button(el, 'Add exercise')).toBeDefined();

    // The arrow keys move along the strip.
    const key = new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true });
    dayNamed(el, 'Sunday, October 11').dispatchEvent(key);
    await stable(f);
    expect(dayHead(el)[0]).toBe('Today');
    expect(TestBed.inject(Router).url).toBe('/');
  });

  it('opens on the day in the address, and on today when it makes no sense', async () => {
    const f = TestBed.createComponent(SessionPage);
    f.componentRef.setInput('day', '2026-10-09');
    await stable(f);
    const el = f.nativeElement as HTMLElement;
    expect(dayHead(el)[0]).toBe('Friday, October 9');
    for (const nonsense of ['2026-10-13', '2020-01-01', 'friday']) {
      f.componentRef.setInput('day', nonsense);
      await stable(f);
      expect(dayHead(el)[0]).toBe('Today');
    }
  });

  it('a today with nothing on it asks what’s first', async () => {
    await logging().deleteLog((await todays()).id, DEMO_PEACH_ID);
    const { el } = await render();
    expect(dayHead(el)).toEqual(['Today', 'Monday, October 12']);
    expect(text(el.querySelector('.first h3'))).toBe('What’s first?');
    expect(days(el).at(-1)!.getAttribute('aria-label')).toBe('Monday, October 12, today');
    expect(button(el, 'Add exercise')).toBeDefined();
  });

  it('logs a set at a time: the exercise joins the day with its first, timed from when it was added', async () => {
    const { f, el } = await render();
    const morning = await todays();
    button(el, 'Add exercise')!.click();
    await stable(f);
    expect(text(overlay().querySelector('h2'))).toBe('Add an exercise');
    // Closing the picker leaves things as they were.
    TestBed.inject(MatBottomSheet).dismiss();
    await stable(f);
    expect(names(el)).toHaveLength(3);

    button(el, 'Add exercise')!.click();
    await stable(f);
    await pick(f, 'barbell back squat');
    // It's at the end of the timeline with its first set open on dials. Nothing is saved yet.
    expect(names(el).at(-1)).toBe('Barbell Back Squat');
    expect(openIn(el)).toBe('Barbell Back Squat');
    expect(which(el)).toBe('Set 1');
    expect(open(el)!.getAttribute('aria-label')).toBe('Barbell Back Squat, set 1');
    expect(
      Array.from(open(el)!.querySelectorAll('[role=slider]')).map((d) =>
        d.getAttribute('aria-label'),
      ),
    ).toEqual(['Reps', 'Weight in kg']);
    expect(el.querySelectorAll('pch-set-editor')).toHaveLength(1);
    expect(await todays()).toEqual(morning);

    await dialTo(f, el, 'Reps', '5');
    await dialTo(f, el, 'Weight in kg', '100');
    later(60);
    button(el, 'Log set 1')!.click();
    await stable(f);
    // The set is a row and the next is open under it, the dials where they
    // were: repeating a set is a tap.
    expect(setsOf(el, 'Barbell Back Squat')).toEqual(['5 × 100 kg']);
    expect(which(el)).toBe('Set 2');
    expect([on(el, 'Reps'), on(el, 'Weight in kg')]).toEqual(['5', '100']);
    later(150);
    button(el, 'Log set 2')!.click();
    await stable(f);
    // The dials turn a rep, or a plate, at a time.
    press(dial(el, 'Reps'), 'ArrowDown');
    press(dial(el, 'Weight in kg'), 'ArrowUp');
    await stable(f);
    later(185);
    button(el, 'Log set 3')!.click();
    await stable(f);

    // Saved on today's log, and shared, with no finishing: the exercise from
    // when it was added, each set from when it was logged.
    const log = await todays();
    expect(log.id).toBe(morning.id);
    expect(isSubmitted(log)).toBe(true);
    const added = log.entries.at(-1)!;
    expect(log.entries).toHaveLength(4);
    expect(added.at).toEqual(FIXED_NOW);
    expect(added.sets).toEqual([
      setLog({ reps: 5, loadKg: 100, at: new Date(FIXED_NOW.getTime() + 60_000) }),
      setLog({ reps: 5, loadKg: 100, at: new Date(FIXED_NOW.getTime() + 210_000) }),
      setLog({ reps: 4, loadKg: 102.5, at: new Date(FIXED_NOW.getTime() + 395_000) }),
    ]);
    // The time it took adds up as it's logged.
    expect(log.durationSeconds).toBe(morning.durationSeconds + 395);
    expect(dayHead(el)[1]).toBe('Monday, October 12 · 4 exercises · 12 sets · 67 min');

    expect(times(el).at(-1)).toBe('9:00 AM');
    expect(setsOf(el, 'Barbell Back Squat')).toEqual(['5 × 100 kg', '5 × 100 kg', '4 × 102.5 kg']);
    const block = open(el)!.closest('.block')!;
    const gaps = Array.from(block.querySelectorAll('.set')).map((s) =>
      text(s.querySelector('.gap')),
    );
    expect(gaps).toEqual([undefined, 'timer 2:30', 'timer 3:05']);
    // The open set comes after the ones logged, in the same card.
    const rows = Array.from(block.querySelectorAll('pch-list-card pch-card > *'));
    expect(rows.map((r) => r.tagName.toLowerCase())).toEqual([
      'pch-swipe-row',
      'pch-swipe-row',
      'pch-swipe-row',
      'pch-set-editor',
    ]);
    expect(which(el)).toBe('Set 4');

    // The timeline ends with how long since the last set.
    later(42);
    f.componentInstance['tick'].set(now);
    await stable(f);
    expect(text(el.querySelector('.now'))).toBe('Resting · 0:42');
  });

  it('while you’re at it the next set is open without asking; later, or put away, it isn’t', async () => {
    await squatted(5);
    later(600);
    const first = await render();
    expect(openIn(first.el)).toBe('Barbell Back Squat');
    expect(which(first.el)).toBe('Set 2');
    expect(text(first.el.querySelector('.now'))).toBe('Resting · 10:00');
    // Closing it leaves the timeline as it is until a set is asked for.
    button(first.el, 'Close')!.click();
    await stable(first.f);
    expect(open(first.el)).toBeNull();
    button(first.el, 'Add set: Barbell Back Squat')!.click();
    await stable(first.f);
    expect(which(first.el)).toBe('Set 2');
    first.f.destroy();

    // Hours on, it's a day's record, not a workout going on.
    later(2 * 3600);
    const { el } = await render();
    expect(setsOf(el, 'Barbell Back Squat')).toEqual(['5 × 100 kg']);
    expect(open(el)).toBeNull();
    expect(el.querySelector('.now')).toBeNull();
  });

  it('starts each exercise from last time’s numbers, and says what they were', async () => {
    const [friday] = await logsOn('2026-10-09');
    const before = friday.entries[0];
    const { f, el } = await render();
    button(el, 'Add exercise')!.click();
    await stable(f);
    await pick(f, before.exerciseName);
    expect(openIn(el)).toBe(before.exerciseName);
    expect(text(open(el)!.querySelector('.hint'))).toMatch(/^Last time: /);
    button(el, 'Log set 1')!.click();
    await stable(f);
    expect(text(open(el)!.closest('.block')!.querySelector('.titles'))).toContain(
      'Last time: 3 sets',
    );
    const { reps, loadKg, seconds, meters } = (await entry(before.exerciseName)).sets[0];
    expect({ reps, loadKg, seconds, meters }).toEqual({ ...before.sets[0], at: undefined });
  });

  it('changes a set in place: tap it, fix the numbers, save', async () => {
    await squatted(5, 5);
    const { f, el } = await render();

    button(el, 'Edit set 1: 5 × 100 kg')!.click();
    await stable(f);
    // The set opens where it is, in place of its row; it's the only one open.
    expect(el.querySelectorAll('pch-set-editor')).toHaveLength(1);
    expect(which(el)).toBe('Editing set 1');
    expect(open(el)!.nextElementSibling?.tagName.toLowerCase()).toBe('pch-swipe-row');
    expect(setsOf(el, 'Barbell Back Squat')).toEqual(['5 × 100 kg']);
    expect([on(el, 'Reps'), on(el, 'Weight in kg')]).toEqual(['5', '100']);
    // The next set waits behind "Add set" meanwhile.
    expect(button(el, 'Add set: Barbell Back Squat')).toBeDefined();
    expect(button(el, 'Log set 3')).toBeUndefined();
    await dialTo(f, el, 'Reps', '8');
    // Leaving it alone changes nothing.
    button(el, 'Cancel editing')!.click();
    await stable(f);
    expect((await entry('Barbell Back Squat')).sets[0].reps).toBe(5);
    expect(which(el)).toBe('Set 3');
    expect(setsOf(el, 'Barbell Back Squat')).toEqual(['5 × 100 kg', '5 × 100 kg']);

    button(el, 'Edit set 1: 5 × 100 kg')!.click();
    await stable(f);
    await dialTo(f, el, 'Reps', '8');
    await dialTo(f, el, 'Weight in kg', '90');
    button(el, 'Save set')!.click();
    await stable(f);
    const [first, second] = (await entry('Barbell Back Squat')).sets;
    // Its numbers change; when it was done doesn't.
    expect(first).toEqual(setLog({ reps: 8, loadKg: 90, at: FIXED_NOW }));
    expect(second.reps).toBe(5);
    expect(setsOf(el, 'Barbell Back Squat')).toEqual(['8 × 90 kg', '5 × 100 kg']);
    // Back to the next set, from the numbers of the last one.
    expect(which(el)).toBe('Set 3');
    expect(on(el, 'Reps')).toBe('5');
  });

  it('removes a set at once, with Undo to put it back where it was', async () => {
    await squatted(5, 4, 3);
    const sets = (await entry('Barbell Back Squat')).sets;
    const time = (await todays()).durationSeconds;
    const toast = toasts();
    const { f, el } = await render();

    button(el, 'Remove set 2 of Barbell Back Squat')!.click();
    await stable(f);
    expect((await entry('Barbell Back Squat')).sets).toEqual([sets[0], sets[2]]);
    expect(toast).toHaveBeenCalledWith(
      'Removed set 2 of Barbell Back Squat.',
      expect.any(Function),
    );
    toast.mock.calls[0][1]!();
    await stable(f);
    expect((await entry('Barbell Back Squat')).sets).toEqual(sets);
    // Putting a set back isn't time spent on it.
    expect((await todays()).durationSeconds).toBe(time);

    // From the set itself too, while it's open.
    button(el, 'Edit set 3: 3 × 100 kg')!.click();
    await stable(f);
    button(el, 'Remove set 3')!.click();
    await stable(f);
    expect((await entry('Barbell Back Squat')).sets).toEqual([sets[0], sets[1]]);
    expect(which(el)).toBe('Set 3');

    // An exercise goes with its last set, and comes back with it.
    for (const n of [2, 1]) {
      button(el, `Remove set ${n} of Barbell Back Squat`)!.click();
      await stable(f);
    }
    expect(names(el)).not.toContain('Barbell Back Squat');
    toast.mock.calls.at(-1)![1]!();
    await stable(f);
    expect(setsOf(el, 'Barbell Back Squat')).toEqual(['5 × 100 kg']);
  });

  it('the last set of a day takes its log with it, and Undo brings the day back', async () => {
    await logging().deleteLog((await todays()).id, DEMO_PEACH_ID);
    const started = await logging().startDay(
      DEMO_PEACH_ID,
      squat(),
      setLog({ reps: 5, loadKg: 100, at: now }),
      now,
      now,
    );
    const toast = toasts();
    const { f, el } = await render();
    expect(names(el)).toEqual(['Barbell Back Squat']);

    button(el, 'Remove set 1 of Barbell Back Squat')!.click();
    await stable(f);
    expect(await logsOn('2026-10-12')).toEqual([]);
    expect(text(el.querySelector('.first h3'))).toBe('What’s first?');
    expect(toast).toHaveBeenCalledWith(
      'Removed set 1 of Barbell Back Squat.',
      expect.any(Function),
    );
    toast.mock.calls[0][1]!();
    await stable(f);
    expect(await logsOn('2026-10-12')).toEqual([started]);
    expect(names(el)).toEqual(['Barbell Back Squat']);

    // The same goes for its only exercise.
    button(el, 'Remove Barbell Back Squat')!.click();
    await stable(f);
    expect(await logsOn('2026-10-12')).toEqual([]);
    expect(toast).toHaveBeenLastCalledWith('Removed Barbell Back Squat.', expect.any(Function));
    toast.mock.calls.at(-1)![1]!();
    await stable(f);
    expect(await logsOn('2026-10-12')).toEqual([started]);
  });

  it('goes back to an earlier exercise for another set, from Add set or the picker', async () => {
    const morning = await todays();
    const [goblet, , plank] = morning.entries;
    const { f, el } = await render();

    button(el, `Add set: ${goblet.exerciseName}`)!.click();
    await stable(f);
    expect(el.querySelectorAll('pch-set-editor')).toHaveLength(1);
    expect(openIn(el)).toBe(goblet.exerciseName);
    expect(text(el.querySelector('.block.current h3'))).toBe(goblet.exerciseName);
    expect(which(el)).toBe('Set 4');

    // Picking an exercise that's already on the day opens its next set, with its dials.
    button(el, 'Add exercise')!.click();
    await stable(f);
    await pick(f, plank.exerciseName);
    expect(names(el)).toEqual(morning.entries.map((e) => e.exerciseName));
    expect(openIn(el)).toBe(plank.exerciseName);
    expect(which(el)).toBe('Set 4');
    expect(text(open(el)!.querySelector('.joiner'))).toBe(':');
    expect(button(el, `Add set: ${goblet.exerciseName}`)).toBeDefined();
    await dialTo(f, el, 'Minutes', '1');
    await dialTo(f, el, 'Seconds', '30');
    button(el, 'Log set 4')!.click();
    await stable(f);
    expect((await entry(plank.exerciseName)).sets.at(-1)).toEqual(
      setLog({ seconds: 90, at: FIXED_NOW }),
    );
    // Hours after the morning's work, that isn't time spent on it.
    expect((await todays()).durationSeconds).toBe(morning.durationSeconds);
  });

  it('removes an exercise and its sets at once, with Undo', async () => {
    const before = (await todays()).entries;
    const toast = toasts();
    const { f, el } = await render();

    button(el, `Remove ${before[0].exerciseName}`)!.click();
    await stable(f);
    expect((await todays()).entries).toEqual(before.slice(1));
    expect(names(el)).toEqual(before.slice(1).map((e) => e.exerciseName));
    expect(toast).toHaveBeenCalledWith(`Removed ${before[0].exerciseName}.`, expect.any(Function));
    toast.mock.calls[0][1]!();
    await stable(f);
    expect((await todays()).entries).toEqual(before);
  });

  it('corrects when an exercise started: tap its time', async () => {
    const before = await todays();
    const [goblet, bench, plank] = before.entries.map((e) => e.exerciseName);
    const { f, el } = await render();
    const time = button(el, `${bench}, started 7:08 AM: change the time`)!;
    expect(text(time)).toBe('7:08 AM');
    time.click();
    await stable(f);
    expect(text(overlay().querySelector('h2'))).toBe(bench);
    const input = overlay().querySelector<HTMLInputElement>('input[type=time]')!;
    expect(input.value).toBe('07:08');
    input.value = '06:30';
    input.dispatchEvent(new Event('input'));
    await stable(f);
    button(overlay(), 'Save')!.click();
    await stable(f);

    // It moves to its place on the timeline, and the day starts when it does.
    const log = await todays();
    expect(log.entries.map((e) => e.exerciseName)).toEqual([bench, goblet, plank]);
    expect(Fmt.time((await entry(bench)).at!)).toBe('6:30 AM');
    expect(log.startedAt).toEqual((await entry(bench)).at);
    expect(names(el)).toEqual([bench, goblet, plank]);
    expect(times(el)).toEqual(['6:30 AM', '7:00 AM', '7:16 AM']);
    // What was logged is as it was.
    expect(log.entries.find((e) => e.exerciseName === bench)!.sets).toEqual(before.entries[1].sets);

    // Not in the future, though.
    button(el, `${plank}, started 7:16 AM: change the time`)!.click();
    await stable(f);
    const again = overlay().querySelector<HTMLInputElement>('input[type=time]')!;
    again.value = '23:00';
    again.dispatchEvent(new Event('input'));
    await stable(f);
    button(overlay(), 'Save')!.click();
    await stable(f);
    expect(times(el)).toEqual(['6:30 AM', '7:00 AM', '7:16 AM']);
  });

  it('logs to any other day the same way: its first set starts that day’s log', async () => {
    const { f, el } = await render();
    dayNamed(el, 'Sunday, October 11').click();
    await stable(f);
    button(el, 'Add exercise')!.click();
    await stable(f);
    await pick(f, 'barbell back squat');
    expect(openIn(el)).toBe('Barbell Back Squat');
    expect(await logsOn('2026-10-11')).toEqual([]);
    await dialTo(f, el, 'Reps', '5');
    button(el, 'Log set 1')!.click();
    await stable(f);

    const [log] = await logsOn('2026-10-11');
    expect(isSubmitted(log)).toBe(true);
    expect(log.sharedWith).toHaveLength(2);
    // The exercise is put at this time of day, there to be corrected; the
    // set wasn't logged as it happened, so it isn't timed, and counts no time.
    expect(log.startedAt.toISOString()).toBe('2026-10-11T09:00:00.000Z');
    expect(log.entries).toHaveLength(1);
    expect(log.entries[0].at).toEqual(log.startedAt);
    expect(log.entries[0].sets).toEqual([setLog({ reps: 5 })]);
    expect(log.durationSeconds).toBe(0);

    expect(dayHead(el)).toEqual(['Yesterday', 'Sunday, October 11 · 1 exercise · 1 set']);
    expect(times(el)).toEqual(['9:00 AM']);
    expect(dayNamed(el, 'Sunday, October 11').querySelector('.mark.on')).not.toBeNull();
    // The next set is open, to carry on.
    expect(which(el)).toBe('Set 2');
    expect(el.querySelector('.now')).toBeNull();
    // Today is as it was.
    dayNamed(el, 'Monday, October 12').click();
    await stable(f);
    expect(open(el)).toBeNull();
    expect(names(el)).toHaveLength(3);
  });

  it('a workout left unfinished from before is shared as it stands; an empty one is dropped', async () => {
    const draft = await logging().startLog(DEMO_PEACH_ID, now);
    await logging().logSet(draft.id, squat(), setLog({ reps: 5, loadKg: 100 }), now);
    const { el } = await render();
    const settled = (await backend.container.logs.getById(draft.id))!;
    expect(isSubmitted(settled)).toBe(true);
    expect(settled.sharedWith).toHaveLength(2);
    // It's on its day, after the morning's, which keeps its own stretch of the timeline.
    expect(el.querySelectorAll('pch-workout-timeline')).toHaveLength(2);
    expect(names(el)).toEqual(['Barbell Back Squat']);
    expect(dayHead(el)[1]).toContain('4 exercises · 10 sets');

    const empty = await logging().startLog(DEMO_PEACH_ID, now);
    await render();
    expect(await backend.container.logs.getById(empty.id)).toBeNull();
  });
});
