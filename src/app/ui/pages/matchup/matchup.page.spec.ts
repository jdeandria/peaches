import { Component } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MATERIAL_ANIMATIONS } from '@angular/material/core';

import { DEMO_PEACH_ID } from '../../../data/demo/demo-seeder';
import { Matchup } from '../../../domain/models/season';
import { exerciseLogEntry, setLog } from '../../../domain/models/workout-log';
import { AppState } from '../../../state/app-state';
import { FIXED_NOW, seededBackend, settle, TestBackend } from '../../../../testing/test-app';
import { MatchupPage } from './matchup.page';

@Component({ template: '' })
class Blank {}

describe('MatchupPage', () => {
  let backend: TestBackend;

  async function setUp(): Promise<Matchup[]> {
    backend = await seededBackend({ routes: [{ path: '**', component: Blank }] });
    TestBed.configureTestingModule({
      providers: [
        ...backend.providers,
        { provide: MATERIAL_ANIMATIONS, useValue: { animationsDisabled: true } },
      ],
    });
    return backend.container.seasons.matchupsFor(DEMO_PEACH_ID);
  }

  async function render(matchupId: string): Promise<ComponentFixture<MatchupPage>> {
    const f = TestBed.createComponent(MatchupPage);
    f.componentRef.setInput('matchupId', matchupId);
    await stable(f);
    return f;
  }

  async function stable(f: ComponentFixture<unknown>): Promise<void> {
    for (let i = 0; i < 5; i++) {
      await settle();
      await f.whenStable();
    }
  }

  const text = (el: Element | null | undefined) => el?.textContent?.replace(/\s+/g, ' ').trim();
  /** The matchup card: each side's score and workouts, and the line that matters. */
  const card = (el: HTMLElement) => {
    const c = el.querySelector('pch-matchup-card')!;
    return {
      when: text(c.querySelector('.pill')),
      sides: Array.from(c.querySelectorAll('.side')).map((s) =>
        [
          text(s.querySelector('.name')),
          text(s.querySelector('.value .pch-visually-hidden')),
          text(s.querySelector('.caption')),
        ].join(' | '),
      ),
      headline: text(c.querySelector('.headline')),
    };
  };

  it('shows this week’s live score, the breakdown and both sides’ workouts', async () => {
    const matchups = await setUp();
    const open = matchups.find((m) => m.status === 'inProgress')!;
    const f = await render(open.id);
    const el: HTMLElement = f.nativeElement;

    expect(text(el.querySelector('h1'))).toBe('You vs Cho');
    expect(text(el.querySelector('.subtitle'))).toBe('Weekend Warriors · Week 3 · Oct 12 – 18');
    // Monday morning: I've done my first workout, Cho nothing yet.
    // The same card as on the Crate, not a link here.
    expect(card(el)).toEqual({
      when: 'Ends in 6 d',
      sides: ['You | 47.8 | 1 workout', 'Cho | 0 | No workouts yet'],
      headline: '47.8 ahead of Cho',
    });
    expect(el.querySelector('pch-matchup-card a')).toBeNull();

    const headings = Array.from(el.querySelectorAll('h2')).map(text);
    expect(headings).toEqual(['Points by category', 'Your workouts', 'Cho’s workouts']);
    // Every category the Crate gave points to, with its weight per par.
    const categories = Array.from(el.querySelectorAll('.category .what .pch-title-small')).map(
      text,
    );
    expect(categories.slice(-6)).toEqual([
      'Run & walk',
      'Ride',
      'Swim & row',
      'Weight moved',
      'Reps',
      'Active minutes',
    ]);
    expect(text(el)).toContain('23 pts per 5 km');
    expect(text(el.querySelector('.category.heading'))).toBe('YouCho');
    expect(text(el)).toContain('Nothing logged this week yet.');

    // A run I log now shows up in the score.
    const log = await backend.container.loggingService.startLog(DEMO_PEACH_ID, FIXED_NOW);
    await backend.container.loggingService.recordEntry(
      log.id,
      exerciseLogEntry({
        exerciseId: 'bw-run',
        exerciseName: 'Run',
        distanceKind: 'runWalk',
        sets: [setLog({ meters: 10_000, seconds: 3000 })],
      }),
    );
    await backend.container.loggingService.submit(log.id, FIXED_NOW);
    TestBed.inject(AppState).bump();
    await stable(f);
    // 10 km = 2 pars at 23; 50 min = 1.11 pars at 25: 73.8 more.
    expect(card(el).sides[0]).toBe('You | 121.6 | 2 workouts');
    expect(card(el).headline).toBe('121.6 ahead of Cho');
    const mine = el.querySelectorAll('.logs > div')[0];
    const links = Array.from(mine.querySelectorAll('a[pch-list-row]')).map((a) =>
      a.getAttribute('href'),
    );
    expect(links).toContain(`/log/${log.id}`);
  });

  it('shows the final score once the week has closed', async () => {
    const matchups = await setUp();
    const done = matchups.find((m) => m.status === 'complete' && m.homePeachId === 'ada')!;
    const f = await render(done.id);
    const el: HTMLElement = f.nativeElement;
    expect(text(el.querySelector('h1'))).toBe('You vs Ada');
    expect(card(el)).toEqual({
      when: 'Final',
      sides: ['You | 181.1 | 4 workouts', 'Ada | 108.8 | 2 workouts'],
      headline: 'You won',
    });
    // Crate-mates' workouts open as shared with the Crate, to view and dispute.
    const theirs = el.querySelectorAll('.logs > div')[1];
    expect(theirs.querySelector('a')?.getAttribute('href')).toMatch(/^\/crates\/.+\/logs\//);
  });

  it('before the week starts, says when it does', async () => {
    const matchups = await setUp();
    const bye = matchups.find((m) => m.status === 'scheduled' && m.awayPeachId === null)!;
    const f = await render(bye.id);
    const el: HTMLElement = f.nativeElement;
    expect(text(el.querySelector('h1'))).toBe('Your bye week');
    expect(card(el)).toEqual({
      when: 'Starts in 6 d',
      sides: ['You | 0 | No workouts yet'],
      headline: 'Bye week: points count, no win or loss',
    });
    expect(el.querySelectorAll('.logs > div')).toHaveLength(1);
  });

  it('says when a matchup does not exist', async () => {
    await setUp();
    const f = await render('nope');
    expect(text(f.nativeElement)).toContain('Matchup not found');
  });
});
