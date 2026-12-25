import { effect } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { TestBed } from '@angular/core/testing';

import { DEMO_PEACH_ID } from '../data/demo/demo-seeder';
import { FIXED_NOW, seededBackend, settle, TestBackend } from '../../testing/test-app';
import { AppState, SessionStatus } from './app-state';
import { STARTUP_TIMEOUT_MS } from './tokens';

describe('AppState', () => {
  let backend: TestBackend;

  beforeEach(async () => {
    backend = await seededBackend();
    TestBed.configureTestingModule({
      providers: [...backend.providers, { provide: STARTUP_TIMEOUT_MS, useValue: 50 }],
    });
  });

  /** Every status the session passes through, in order. */
  function statuses(state: AppState): SessionStatus[] {
    const seen: SessionStatus[] = [];
    TestBed.runInInjectionContext(() => effect(() => void seen.push(state.status())));
    return seen;
  }

  it('is ready once the Peach exists, without waiting for Seasons to sync', async () => {
    // A Firestore write that the server never acknowledges (no connection).
    const sync = vi
      .spyOn(backend.container.seasonService, 'syncPeach')
      .mockReturnValue(new Promise(() => undefined));
    const state = TestBed.inject(AppState);
    await settle();
    expect(sync).toHaveBeenCalled();
    expect(state.status()).toBe('ready');
  });

  it('my matchups are those in Crates I am still in', async () => {
    const { crates, crateService } = backend.container;
    const state = TestBed.inject(AppState);
    const seasonsOf = async (name: string) => {
      const crate = (await firstValueFrom(crates.watchCratesFor(DEMO_PEACH_ID))).find(
        (c) => c.name === name,
      )!;
      const seasons = await backend.container.seasons.forCrate(crate.id);
      return { crate, ids: new Set(seasons.map((s) => s.id)) };
    };
    const warriors = await seasonsOf('Weekend Warriors');
    const lifters = await seasonsOf('Lunch Break Lifters');
    await settle();
    const mine = () => new Set(state.myMatchups.value()!.map((m) => m.seasonId));
    expect(mine()).toEqual(new Set([...warriors.ids, ...lifters.ids]));

    // I delete my Crate: its matchups stay on record, but are not mine to play.
    await crateService.deleteCrate(lifters.crate.id, DEMO_PEACH_ID, FIXED_NOW);
    await settle();
    expect(mine()).toEqual(warriors.ids);
    expect(
      (await backend.container.seasons.matchupsFor(DEMO_PEACH_ID)).some((m) =>
        lifters.ids.has(m.seasonId),
      ),
    ).toBe(true);

    // Leaving one does the same.
    await crateService.leave(warriors.crate.id, DEMO_PEACH_ID);
    await settle();
    expect(state.myMatchups.value()).toEqual([]);
  });

  it('refetches every query once the background sync finishes', async () => {
    let finish!: () => void;
    vi.spyOn(backend.container.seasonService, 'syncPeach').mockReturnValue(
      new Promise<void>((resolve) => (finish = resolve)),
    );
    const state = TestBed.inject(AppState);
    await settle();
    const before = state.revision();
    finish();
    await settle();
    expect(state.revision()).toBeGreaterThan(before);
  });

  it('offers to try again when the profile takes too long, and carries on if it arrives', async () => {
    // A new Peach's profile is a write the server never acknowledges.
    let arrive!: () => void;
    const ensure = backend.container.sessionService.ensurePeach.bind(
      backend.container.sessionService,
    );
    vi.spyOn(backend.container.sessionService, 'ensurePeach').mockImplementation(
      (...args) => new Promise((resolve) => (arrive = () => resolve(ensure(...args)))),
    );
    const state = TestBed.inject(AppState);
    await settle();
    expect(state.status()).toBe('loading');
    await settle(60);
    expect(state.status()).toBe('error');
    arrive();
    await settle();
    expect(state.status()).toBe('ready');
  });

  it('never shows the error when the profile loads in time', async () => {
    const state = TestBed.inject(AppState);
    const seen = statuses(state);
    await settle(60);
    TestBed.tick();
    expect(seen).not.toContain('error');
    expect(state.status()).toBe('ready');
  });
});
