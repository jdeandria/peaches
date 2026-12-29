import { Component } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MatBottomSheet } from '@angular/material/bottom-sheet';
import { MATERIAL_ANIMATIONS } from '@angular/material/core';
import { Router } from '@angular/router';

import { DEMO_PEACH_ID } from '../../../data/demo/demo-seeder';
import { loggableFromCatalog } from '../../../domain/exercises/loggable';
import { isSubmitted, setLog, WorkoutLog } from '../../../domain/models/workout-log';
import { AppState } from '../../../state/app-state';
import { CLOCK } from '../../../state/tokens';
import { FIXED_NOW, seededBackend, settle, TestBackend } from '../../../../testing/test-app';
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

  afterEach(() => TestBed.inject(MatBottomSheet).dismiss());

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
  const draft = async (): Promise<WorkoutLog> => (await logging().currentLog(DEMO_PEACH_ID))!;
  const squat = () => loggableFromCatalog(backend.container.catalog.require('bb-back-squat'));
  const plank = () => loggableFromCatalog(backend.container.catalog.require('bw-forearm-plank'));

  /** A workout under way with a squat in it, before the page opens. */
  async function underWay(): Promise<WorkoutLog> {
    const log = await logging().startLog(DEMO_PEACH_ID, now);
    return logging().addExercise(log.id, squat());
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
  /** Each exercise on the timeline: its name, then its sets as they read. */
  const timeline = (el: HTMLElement) =>
    Array.from(el.querySelectorAll('pch-workout-timeline .block')).map((b) => [
      text(b.querySelector('h3')),
      ...Array.from(b.querySelectorAll('.set .what')).map(text),
    ]);

  it('with nothing under way, offers to start, over this week and the latest workouts', async () => {
    const { el } = await render();
    expect(text(el.querySelector('h1'))).toBe('Workout');
    expect(text(el.querySelector('.subtitle'))).toBe('Monday, October 12');
    expect(text(el.querySelector('.hero h2'))).toBe('Ready when you are');
    expect(button(el, 'Start workout')).toBeDefined();
    expect(el.querySelector('pch-set-editor')).toBeNull();
    expect(el.querySelector('pch-workout-timeline')).toBeNull();

    const tiles = Array.from(el.querySelectorAll('pch-stat-tiles .tile')).map((t) =>
      [t.querySelector('.value'), t.querySelector('.label')].map(text).join(' '),
    );
    expect(tiles).toEqual(['1 Workout', '9 Sets', '60 min Active time']);
    // The latest finished workouts, each opening on its own page.
    const recent = Array.from(el.querySelectorAll<HTMLAnchorElement>('a[pch-list-row]'));
    expect(recent).toHaveLength(3);
    expect(text(recent[0])).toContain('Mon, Oct 12 · 7:00 AM');
    expect(text(recent[0])).toContain('3 exercises · 9 sets · 1:00:00');
    const [latest] = (await backend.container.logs.forPeach(DEMO_PEACH_ID)).filter(isSubmitted);
    expect(recent[0].getAttribute('href')).toBe(`/log/${latest.id}`);
    expect(el.querySelector('a[href="/you?view=history"]')).not.toBeNull();
  });

  it('starting picks the first exercise; nothing starts without one', async () => {
    const { f, el } = await render();
    button(el, 'Start workout')!.click();
    await stable(f);
    expect(text(overlay().querySelector('h2'))).toBe('First exercise');
    // Closing the picker leaves things as they were.
    TestBed.inject(MatBottomSheet).dismiss();
    await stable(f);
    expect(await logging().currentLog(DEMO_PEACH_ID)).toBeNull();

    button(el, 'Start workout')!.click();
    await stable(f);
    await pick(f, 'barbell back squat');
    const log = await draft();
    expect(log.entries.map((e) => [e.exerciseName, e.sets.length])).toEqual([
      ['Barbell Back Squat', 0],
    ]);
    expect(log.timerStartedAt).toEqual(now);

    // The workout is on: its clock, its timeline, and the first set ready to log.
    expect(text(el.querySelector('.clock'))).toBe('0:00');
    expect(timeline(el)).toEqual([['Barbell Back Squat']]);
    expect(text(el.querySelector('.now'))).toBe('Ready for your first set');
    // The first set is open on the timeline, under its exercise, on dials.
    expect(openIn(el)).toBe('Barbell Back Squat');
    expect(which(el)).toBe('Set 1');
    expect(open(el)!.getAttribute('aria-label')).toBe('Barbell Back Squat, set 1');
    expect(
      Array.from(open(el)!.querySelectorAll('[role=slider]')).map((d) =>
        d.getAttribute('aria-label'),
      ),
    ).toEqual(['Reps', 'Weight in kg']);
    expect(button(el, 'Log set 1')).toBeDefined();
    // The timeline is the only place a set is entered.
    expect(el.querySelectorAll('pch-set-editor')).toHaveLength(1);
    // Nothing to finish yet.
    expect(button(el, 'Finish')!.disabled).toBe(true);
  });

  it('logs sets one tap at a time, each on the timeline with the rest before it', async () => {
    await underWay();
    const { f, el } = await render();
    await dialTo(f, el, 'Reps', '5');
    await dialTo(f, el, 'Weight in kg', '100');

    later(60);
    button(el, 'Log set 1')!.click();
    await stable(f);
    // The set is on the timeline and the next is open under it, the dials
    // where they were: repeating a set is a tap.
    expect(timeline(el)).toEqual([['Barbell Back Squat', '5 × 100 kg']]);
    expect(which(el)).toBe('Set 2');
    expect(on(el, 'Reps')).toBe('5');
    expect(on(el, 'Weight in kg')).toBe('100');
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

    const log = await draft();
    expect(log.entries[0].sets).toEqual([
      setLog({ reps: 5, loadKg: 100, at: new Date(FIXED_NOW.getTime() + 60_000) }),
      setLog({ reps: 5, loadKg: 100, at: new Date(FIXED_NOW.getTime() + 210_000) }),
      setLog({ reps: 4, loadKg: 102.5, at: new Date(FIXED_NOW.getTime() + 395_000) }),
    ]);
    expect(timeline(el)).toEqual([
      ['Barbell Back Squat', '5 × 100 kg', '5 × 100 kg', '4 × 102.5 kg'],
    ]);
    const gaps = Array.from(el.querySelectorAll('.set')).map((s) => text(s.querySelector('.gap')));
    expect(gaps.slice(0, 3)).toEqual([undefined, 'timer 2:30', 'timer 3:05']);
    // The open set comes after the ones logged, in the same card.
    const rows = Array.from(el.querySelectorAll('.block pch-list-card pch-card > *'));
    expect(rows.map((r) => r.tagName.toLowerCase())).toEqual([
      'pch-swipe-row',
      'pch-swipe-row',
      'pch-swipe-row',
      'pch-set-editor',
    ]);
    expect(which(el)).toBe('Set 4');
    expect(button(el, 'Finish')!.disabled).toBe(false);

    // "Now" counts up from the last set.
    later(42);
    f.componentInstance['tick'].set(now);
    await stable(f);
    expect(text(el.querySelector('.now'))).toBe('Resting · 0:42');
  });

  it('starts each exercise from last time’s numbers, and says what they were', async () => {
    const [latest] = (await backend.container.logs.forPeach(DEMO_PEACH_ID)).filter(isSubmitted);
    const before = latest.entries[0];
    const log = await logging().startLog(DEMO_PEACH_ID, now);
    await logging().addExercise(log.id, {
      id: before.exerciseId,
      name: before.exerciseName,
      track: before.track,
      takesLoad: before.takesLoad,
      distanceKind: before.distanceKind,
    });
    const { f, el } = await render();
    expect(text(el.querySelector('.block .titles'))).toContain('Last time: 3 sets');
    expect(which(el)).toBe('Set 1');
    expect(text(open(el)!.querySelector('.hint'))).toMatch(/^Last time: /);
    button(el, 'Log set 1')!.click();
    await stable(f);
    const { reps, loadKg, seconds, meters } = (await draft()).entries[0].sets[0];
    expect({ reps, loadKg, seconds, meters }).toEqual(before.sets[0]);
  });

  it('changes a set in place: tap it, fix the numbers, save', async () => {
    const started = await underWay();
    await logging().logSet(started.id, squat(), setLog({ reps: 5, loadKg: 100 }), now);
    await logging().logSet(started.id, squat(), setLog({ reps: 5, loadKg: 100 }), later(120));
    const { f, el } = await render();

    button(el, 'Edit set 1: 5 × 100 kg')!.click();
    await stable(f);
    // The set opens where it is, in place of its row; it's the only one open.
    expect(el.querySelectorAll('pch-set-editor')).toHaveLength(1);
    expect(which(el)).toBe('Editing set 1');
    expect(open(el)!.nextElementSibling?.tagName.toLowerCase()).toBe('pch-swipe-row');
    expect(timeline(el)).toEqual([['Barbell Back Squat', '5 × 100 kg']]);
    expect([on(el, 'Reps'), on(el, 'Weight in kg')]).toEqual(['5', '100']);
    // The next set waits behind "Add set" meanwhile.
    expect(button(el, 'Add set: Barbell Back Squat')).toBeDefined();
    expect(button(el, 'Log set 3')).toBeUndefined();
    await dialTo(f, el, 'Reps', '8');
    // Leaving it alone changes nothing.
    button(el, 'Cancel editing')!.click();
    await stable(f);
    expect((await draft()).entries[0].sets[0].reps).toBe(5);
    expect(which(el)).toBe('Set 3');
    expect(timeline(el)).toEqual([['Barbell Back Squat', '5 × 100 kg', '5 × 100 kg']]);

    button(el, 'Edit set 1: 5 × 100 kg')!.click();
    await stable(f);
    await dialTo(f, el, 'Reps', '8');
    await dialTo(f, el, 'Weight in kg', '90');
    button(el, 'Save set')!.click();
    await stable(f);
    const [first, second] = (await draft()).entries[0].sets;
    // Its numbers change; when it was done doesn't.
    expect(first).toEqual(setLog({ reps: 8, loadKg: 90, at: FIXED_NOW }));
    expect(second.reps).toBe(5);
    expect(timeline(el)).toEqual([['Barbell Back Squat', '8 × 90 kg', '5 × 100 kg']]);
    // Back to the next set, from the numbers of the last one.
    expect(which(el)).toBe('Set 3');
    expect(on(el, 'Reps')).toBe('5');
  });

  it('removes a set at once, with Undo to put it back where it was', async () => {
    const started = await underWay();
    for (const reps of [5, 4, 3]) {
      await logging().logSet(started.id, squat(), setLog({ reps, loadKg: 100 }), later(60));
    }
    const sets = (await draft()).entries[0].sets;
    const toast = vi.spyOn(TestBed.inject(AppState), 'toast').mockImplementation(() => undefined);
    const { f, el } = await render();

    button(el, 'Remove set 2 of Barbell Back Squat')!.click();
    await stable(f);
    expect((await draft()).entries[0].sets).toEqual([sets[0], sets[2]]);
    expect(toast).toHaveBeenCalledWith(
      'Removed set 2 of Barbell Back Squat.',
      expect.any(Function),
    );
    toast.mock.calls[0][1]!();
    await stable(f);
    expect((await draft()).entries[0].sets).toEqual(sets);

    // From the set itself too, while it's open.
    button(el, 'Edit set 3: 3 × 100 kg')!.click();
    await stable(f);
    button(el, 'Remove set 3')!.click();
    await stable(f);
    expect((await draft()).entries[0].sets).toEqual([sets[0], sets[1]]);
    expect(which(el)).toBe('Set 3');
  });

  it('adds exercises as you go, and goes back to an earlier one for another set', async () => {
    const started = await underWay();
    await logging().logSet(started.id, squat(), setLog({ reps: 5, loadKg: 100 }), now);
    const { f, el } = await render();

    button(el, 'Add exercise')!.click();
    await stable(f);
    expect(text(overlay().querySelector('h2'))).toBe('Add an exercise');
    await pick(f, 'forearm plank');
    expect(timeline(el).map(([name]) => name)).toEqual(['Barbell Back Squat', 'Forearm Plank']);
    // The open set moves to the new exercise, with dials for how it's logged.
    expect(openIn(el)).toBe('Forearm Plank');
    expect(text(open(el)!.querySelector('.joiner'))).toBe(':');
    await dialTo(f, el, 'Minutes', '1');
    await dialTo(f, el, 'Seconds', '30');
    button(el, 'Log set 1')!.click();
    await stable(f);
    expect((await draft()).entries[1].sets[0].seconds).toBe(90);

    // Another squat set: it opens there instead, and the plank offers "Add set".
    button(el, 'Add set: Barbell Back Squat')!.click();
    await stable(f);
    expect(el.querySelectorAll('pch-set-editor')).toHaveLength(1);
    expect(openIn(el)).toBe('Barbell Back Squat');
    expect(text(el.querySelector('.block.current h3'))).toBe('Barbell Back Squat');
    expect(button(el, 'Add set: Forearm Plank')).toBeDefined();
    button(el, 'Log set 2')!.click();
    await stable(f);
    expect((await draft()).entries.map((e) => e.sets.length)).toEqual([2, 1]);
  });

  it('removes an exercise and its sets at once, with Undo', async () => {
    const started = await underWay();
    await logging().logSet(started.id, squat(), setLog({ reps: 5, loadKg: 100 }), now);
    await logging().logSet(started.id, plank(), setLog({ seconds: 60 }), later(90));
    const before = (await draft()).entries;
    const toast = vi.spyOn(TestBed.inject(AppState), 'toast').mockImplementation(() => undefined);
    const { f, el } = await render();
    expect(openIn(el)).toBe('Forearm Plank');

    button(el, 'Remove Barbell Back Squat')!.click();
    await stable(f);
    expect((await draft()).entries.map((e) => e.exerciseName)).toEqual(['Forearm Plank']);
    expect(toast).toHaveBeenCalledWith('Removed Barbell Back Squat.', expect.any(Function));
    toast.mock.calls[0][1]!();
    await stable(f);
    expect((await draft()).entries).toEqual(before);

    // With the last one gone, the workout asks what's first again.
    button(el, 'Remove Barbell Back Squat')!.click();
    await stable(f);
    button(el, 'Remove Forearm Plank')!.click();
    await stable(f);
    expect(text(el.querySelector('.first h2'))).toBe('What’s first?');
    expect(el.querySelector('pch-set-editor')).toBeNull();
  });

  it('Finish shares the workout and opens what it came to', async () => {
    const started = await underWay();
    await logging().logSet(started.id, squat(), setLog({ reps: 5, loadKg: 100 }), now);
    // An exercise added and never done isn't part of the workout.
    await logging().addExercise(started.id, plank());
    const toast = vi.spyOn(TestBed.inject(AppState), 'toast').mockImplementation(() => undefined);
    const { f, el } = await render();
    later(1500);
    button(el, 'Finish')!.click();
    await stable(f);

    const log = (await backend.container.logs.getById(started.id))!;
    expect(isSubmitted(log)).toBe(true);
    expect(log.durationSeconds).toBe(1500);
    expect(log.sharedWith).toHaveLength(2);
    expect(log.entries.map((e) => e.exerciseName)).toEqual(['Barbell Back Squat']);
    expect(toast).toHaveBeenCalledWith('Workout logged. Nice work.');
    expect(TestBed.inject(Router).url).toBe(`/log/${log.id}`);
  });

  it('discards a workout at once, with Undo to carry on', async () => {
    const started = await underWay();
    await logging().logSet(started.id, squat(), setLog({ reps: 5, loadKg: 100 }), now);
    const toast = vi.spyOn(TestBed.inject(AppState), 'toast').mockImplementation(() => undefined);
    const { f, el } = await render();
    button(el, 'Discard workout')!.click();
    await stable(f);
    expect(await logging().currentLog(DEMO_PEACH_ID)).toBeNull();
    expect(text(el.querySelector('.hero h2'))).toBe('Ready when you are');
    expect(toast).toHaveBeenCalledWith('Workout discarded.', expect.any(Function));
    toast.mock.calls[0][1]!();
    await stable(f);
    expect((await draft()).entries[0].sets).toHaveLength(1);
    expect(timeline(el)).toEqual([['Barbell Back Squat', '5 × 100 kg']]);
  });

  it('the clock runs only while the tab is open', async () => {
    const started = await underWay();
    await logging().pauseTimer(started.id, later(600));
    // An hour away doesn't count.
    later(3600);
    const { f, el } = await render();
    expect((await draft()).timerStartedAt).toEqual(now);
    expect(text(el.querySelector('.clock'))).toBe('10:00');
    later(30);
    f.destroy();
    await settle();
    expect(await draft()).toMatchObject({ timerStartedAt: null, durationSeconds: 630 });
  });
});
