import { Component } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MatBottomSheet } from '@angular/material/bottom-sheet';
import { MATERIAL_ANIMATIONS } from '@angular/material/core';
import { MatDialog } from '@angular/material/dialog';
import { Router } from '@angular/router';

import { DEMO_PEACH_ID } from '../../../data/demo/demo-seeder';
import { localDateOfLocal } from '../../../domain/core/local-date';
import { AppState } from '../../../state/app-state';
import { isSubmitted, setLog, WorkoutLog } from '../../../domain/models/workout-log';
import { FIXED_NOW, seededBackend, settle, TestBackend } from '../../../../testing/test-app';
import { LogPage } from './log.page';

@Component({ template: '' })
class Blank {}

describe('LogPage', () => {
  let backend: TestBackend;

  beforeEach(async () => {
    localStorage.clear();
    backend = await seededBackend({ routes: [{ path: '**', component: Blank }] });
    TestBed.configureTestingModule({
      providers: [
        ...backend.providers,
        { provide: MATERIAL_ANIMATIONS, useValue: { animationsDisabled: true } },
      ],
    });
  });

  afterEach(() => {
    TestBed.inject(MatBottomSheet).dismiss();
    TestBed.inject(MatDialog).closeAll();
  });

  /** Renders the page for the workout `logId`. */
  async function render(logId: string) {
    const f = TestBed.createComponent(LogPage);
    f.componentRef.setInput('logId', logId);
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

  /** My finished workouts, newest first. */
  const finished = async (): Promise<WorkoutLog[]> =>
    (await backend.container.logs.forPeach(DEMO_PEACH_ID)).filter(isSubmitted);
  const saved = async (id: string) => (await backend.container.logs.getById(id))!;

  const text = (el: Element | null | undefined) => el?.textContent?.replace(/\s+/g, ' ').trim();
  const button = (root: ParentNode, name: string) =>
    Array.from(root.querySelectorAll<HTMLButtonElement>('button')).find(
      (b) => (b.getAttribute('aria-label') ?? text(b)) === name || text(b)?.endsWith(name),
    );
  const overlay = () => document.querySelector<HTMLElement>('.cdk-overlay-container')!;
  const type = (input: HTMLInputElement, value: string) => {
    input.value = value;
    input.dispatchEvent(new Event('input'));
  };
  const pick = async (f: ComponentFixture<unknown>, el: HTMLElement, search: string) => {
    button(el, 'Add exercise')!.click();
    await stable(f);
    type(overlay().querySelector<HTMLInputElement>('input[type=search]')!, search);
    await stable(f);
  };
  const rows = () => Array.from(overlay().querySelectorAll<HTMLButtonElement>('button.row'));
  const press = (target: HTMLElement, key: string) =>
    target.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
  /** The open set, on the timeline. */
  const open = (el: HTMLElement) =>
    el.querySelector<HTMLElement>('pch-workout-timeline pch-set-editor');
  /** Types a number into a dial of the open set. */
  const dialTo = async (
    f: ComponentFixture<unknown>,
    el: HTMLElement,
    label: string,
    v: string,
  ) => {
    press(open(el)!.querySelector<HTMLElement>(`[role=slider][aria-label="${label}"]`)!, 'Enter');
    await stable(f);
    const input = open(el)!.querySelector<HTMLInputElement>(`input[aria-label="${label}"]`)!;
    input.value = v;
    press(input, 'Enter');
    await stable(f);
  };
  /** The exercise the open set is under. */
  const openIn = (el: HTMLElement) => text(open(el)?.closest('.block')?.querySelector('h3'));
  const which = (el: HTMLElement) => text(open(el)?.querySelector('.which'));
  const setRows = (el: HTMLElement) =>
    Array.from(el.querySelectorAll<HTMLButtonElement>('pch-workout-timeline .set button.open'));

  it('shows a finished workout as its timeline, with nothing being edited', async () => {
    const [latest] = await finished();
    const { el } = await render(latest.id);
    expect(text(el.querySelector('h1'))).toBe('Mon, Oct 12');
    // The same tiles as the week's stats, with how long it took first.
    const tiles = Array.from(el.querySelectorAll('pch-stat-tiles .label')).map(text);
    expect(tiles[0]).toBe('Session time');
    expect(Array.from(el.querySelectorAll('pch-workout-timeline h3')).map(text)).toEqual(
      latest.entries.map((e) => e.exerciseName),
    );
    expect(setRows(el)).toHaveLength(latest.entries.reduce((n, e) => n + e.sets.length, 0));
    // It's over: no clock, no "now", nothing to finish, and no set open until one is tapped.
    expect(el.querySelector('.clock')).toBeNull();
    expect(el.querySelector('pch-workout-timeline .now')).toBeNull();
    expect(el.querySelector('pch-set-editor')).toBeNull();
    expect(button(el, 'Add exercise')).toBeDefined();
    expect(
      Array.from(el.querySelectorAll('button')).some((b) => text(b)?.startsWith('Finish')),
    ).toBe(false);
  });

  it('changes, adds and removes sets after the fact', async () => {
    const [latest] = await finished();
    const [first] = latest.entries;
    const toast = vi.spyOn(TestBed.inject(AppState), 'toast').mockImplementation(() => undefined);
    const { f, el } = await render(latest.id);

    // Tap a set to change it.
    setRows(el)[0].click();
    await stable(f);
    // It opens in place, on dials.
    const total = setRows(el).length + 1;
    expect(openIn(el)).toBe(first.exerciseName);
    expect(which(el)).toBe('Editing set 1');
    expect(open(el)!.parentElement!.firstElementChild).toBe(open(el));
    await dialTo(f, el, 'Reps', '13');
    button(el, 'Save set')!.click();
    await stable(f);
    const changed = (await saved(latest.id)).entries[0];
    expect(changed.sets[0]).toEqual({ ...first.sets[0], reps: 13 });
    expect(changed.sets.slice(1)).toEqual(first.sets.slice(1));
    // Saved, and a row again.
    expect(open(el)).toBeNull();
    expect(setRows(el)).toHaveLength(total);
    expect(setRows(el)[0].getAttribute('aria-label')).toMatch(/^Edit set 1: 13 /);

    // Another set of the same exercise, from the numbers of its last.
    button(el, `Add set: ${first.exerciseName}`)!.click();
    await stable(f);
    const next = first.sets.length + 1;
    expect(openIn(el)).toBe(first.exerciseName);
    expect(which(el)).toBe(`Set ${next}`);
    button(el, `Log set ${next}`)!.click();
    await stable(f);
    const added = (await saved(latest.id)).entries[0].sets;
    expect(added).toHaveLength(next);
    // It's today's, so the set is timed like any logged today.
    expect(localDateOfLocal(latest.startedAt)).toBe(localDateOfLocal(FIXED_NOW));
    expect(added[next - 1]).toEqual({ ...changed.sets[next - 2], at: FIXED_NOW });
    // The one after it is open now; Close puts it away.
    expect(which(el)).toBe(`Set ${next + 1}`);
    button(open(el)!, 'Close')!.click();
    await stable(f);
    expect(open(el)).toBeNull();

    // And one taken out, with Undo.
    button(el, `Remove set ${next} of ${first.exerciseName}`)!.click();
    await stable(f);
    expect((await saved(latest.id)).entries[0].sets).toHaveLength(next - 1);
    expect(toast).toHaveBeenCalledWith(
      `Removed set ${next} of ${first.exerciseName}.`,
      expect.any(Function),
    );
    toast.mock.calls.at(-1)![1]!();
    await stable(f);
    expect((await saved(latest.id)).entries[0].sets).toEqual(added);
  });

  it('leads with recent exercises and crate-mates’ ones, tagged with who', async () => {
    const [latest] = await finished();
    const { f, el } = await render(latest.id);
    button(el, 'Add exercise')!.click();
    await stable(f);
    const groups = Array.from(overlay().querySelectorAll('h3.group')).map(text);
    expect(groups).toEqual(['Recent', 'From your Crates', 'All exercises']);
    expect(text(overlay())).toContain('Last time:');
    expect(text(overlay())).toContain('From Ada');
  });

  it('the picker: Enter takes the top match, Escape clears, arrows move through results', async () => {
    const [latest] = await finished();
    const { f, el } = await render(latest.id);
    await pick(f, el, 'pushups');
    const search = overlay().querySelector<HTMLInputElement>('input[type=search]')!;
    expect(text(rows()[0].querySelector('.pch-body-large'))).toBe('Push Up');

    search.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
    expect(document.activeElement).toBe(rows()[0]);
    rows()[0].dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true }));
    expect(document.activeElement).toBe(search);

    const escape = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
    search.dispatchEvent(escape);
    await stable(f);
    expect(escape.defaultPrevented).toBe(true);
    expect(search.value).toBe('');
    // The sheet stays open for another search.
    expect(overlay().querySelector('input[type=search]')).not.toBeNull();

    type(search, 'bodyweight squat');
    await stable(f);
    search.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    await stable(f);
    await settle(300);
    await stable(f);
    // Straight on to its first set.
    // Straight on to its first set, open under its name at the end of the timeline.
    expect(openIn(el)).toBe('Bodyweight Squat');
    expect(which(el)).toBe('Set 1');
    expect(Array.from(el.querySelectorAll('pch-workout-timeline h3')).map(text).at(-1)).toBe(
      'Bodyweight Squat',
    );
    // Nothing is saved until a set is logged.
    expect((await saved(latest.id)).entries).toEqual(latest.entries);
  });

  it('makes up an exercise on the spot', async () => {
    const [latest] = await finished();
    const { f, el } = await render(latest.id);
    await pick(f, el, 'Rucking');
    rows()
      .find((b) => text(b)?.includes('Create “Rucking”'))!
      .click();
    await stable(f);
    rows()
      .find((b) => text(b)?.endsWith('Reps with weight'))!
      .click();
    await stable(f);
    await settle(300);
    await stable(f);
    await dialTo(f, el, 'Reps', '20');
    button(el, 'Log set 1')!.click();
    await stable(f);
    const log = await saved(latest.id);
    const rucking = log.entries.find((e) => e.exerciseName === 'Rucking')!;
    expect(rucking).toMatchObject({ track: 'reps', takesLoad: true });
    expect(rucking.exerciseId.startsWith('custom-')).toBe(true);
    expect(rucking.sets).toEqual([setLog({ reps: 20, at: FIXED_NOW })]);
    expect(rucking.at).toEqual(FIXED_NOW);
  });

  it('edits when it was and how long it took', async () => {
    const [latest] = await finished();
    const { f, el } = await render(latest.id);
    button(el, 'Edit details')!.click();
    await stable(f);
    type(overlay().querySelector<HTMLInputElement>('input[inputmode=numeric]')!, '50');
    await stable(f);
    button(overlay(), 'Save')!.click();
    await stable(f);
    expect((await backend.container.logs.getById(latest.id))!.durationSeconds).toBe(3000);
  });

  it('removes an exercise at once, with Undo to put it back', async () => {
    const log = (await backend.container.logs.forPeach(DEMO_PEACH_ID)).find(
      (l) => isSubmitted(l) && l.entries.length > 1,
    )!;
    const [first] = log.entries;
    const toast = vi.spyOn(TestBed.inject(AppState), 'toast').mockImplementation(() => undefined);
    const { f, el } = await render(log.id);

    button(el, `Remove ${first.exerciseName}`)!.click();
    await stable(f);
    let saved = (await backend.container.logs.getById(log.id))!;
    expect(saved.entries.map((e) => e.exerciseId)).not.toContain(first.exerciseId);
    expect(toast).toHaveBeenCalledWith(`Removed ${first.exerciseName}.`, expect.any(Function));

    toast.mock.calls[0][1]!();
    await stable(f);
    saved = (await backend.container.logs.getById(log.id))!;
    expect(saved.entries.find((e) => e.exerciseId === first.exerciseId)).toEqual(first);
  });

  it('deletes a finished workout, with Undo', async () => {
    const toast = vi.spyOn(TestBed.inject(AppState), 'toast').mockImplementation(() => undefined);
    const [latest] = (await backend.container.logs.forPeach(DEMO_PEACH_ID)).filter(isSubmitted);
    const { f, el } = await render(latest.id);
    button(el, 'Delete workout')!.click();
    await stable(f);
    expect(await backend.container.logs.getById(latest.id)).toBeNull();
    expect(TestBed.inject(Router).url).toBe('/');
    expect(toast).toHaveBeenCalledWith('Deleted Mon, Oct 12’s workout.', expect.any(Function));
    toast.mock.calls[0][1]!();
    await stable(f);
    expect((await backend.container.logs.getById(latest.id))?.entries).toEqual(latest.entries);
  });

  it('says when a workout does not exist', async () => {
    const { el } = await render('nope');
    expect(text(el)).toContain('Workout not found');
  });

  it('a workout still under way belongs to the Workout tab', async () => {
    const draft = await backend.container.loggingService.startLog(
      DEMO_PEACH_ID,
      TestBed.inject(AppState).now(),
    );
    await render(draft.id);
    expect(TestBed.inject(Router).url).toBe('/');
  });
});
