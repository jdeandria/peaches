import {
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  inject,
  signal,
} from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { MatButton, MatIconButton } from '@angular/material/button';
import { MatTooltip } from '@angular/material/tooltip';

import { localDateOfLocal, startOfWeek } from '../../../domain/core/local-date';
import {
  elapsedSeconds,
  isSubmitted,
  totalSets,
  WorkoutLog,
} from '../../../domain/models/workout-log';
import { AppState } from '../../../state/app-state';
import { LoadingIndicator } from '../../expressive/loading-indicator';
import { Fmt } from '../../format';
import { ListCard } from '../../layout/list-card';
import { ListRow } from '../../layout/list-row';
import { Page } from '../../layout/page';
import { Section } from '../../layout/section';
import { Stagger } from '../../layout/stagger';
import { StatTile, StatTiles } from '../../layout/stat-tiles';
import { LogEditor } from '../log/log-editor';
import { SetComposer } from '../log/set-composer';
import { WorkoutTimeline } from '../log/workout-timeline';

/** How often the clock ticks while a workout is on. */
const CLOCK_MS = 1000;
/** Finished workouts listed under "Recent". */
const RECENT = 3;

interface RecentRow {
  readonly id: string;
  readonly day: string;
  readonly summary: string;
}

/**
 * The Workout tab: one workout at a time, logged as it happens.
 *
 * With none under way it offers to start one (which begins by picking the
 * first exercise), over this week's numbers and the latest workouts. Under
 * way, it's a timeline of the exercises and sets so far, with the next set
 * docked at the bottom: set the numbers, log it, repeat. Sets and exercises
 * can be changed or removed as you go. Finish shares it with your Crates.
 *
 * The session clock runs only while this tab is open and in view.
 */
@Component({
  selector: 'pch-session-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ListCard,
    ListRow,
    LoadingIndicator,
    MatButton,
    MatIconButton,
    MatTooltip,
    Page,
    RouterLink,
    Section,
    SetComposer,
    Stagger,
    StatTiles,
    WorkoutTimeline,
  ],
  templateUrl: './session.page.html',
  styleUrl: './session.page.scss',
})
export class SessionPage {
  private readonly state = inject(AppState);
  private readonly router = inject(Router);

  private readonly me = this.state.peachId;
  private readonly myLogs = this.state.myLogs.value;
  protected readonly units = this.state.units;

  protected readonly loading = computed(() => this.myLogs() === undefined);
  /** The workout under way, if there is one. */
  protected readonly log = computed<WorkoutLog | null>(
    () => this.myLogs()?.find((l) => !isSubmitted(l)) ?? null,
  );
  protected readonly editor = new LogEditor(this.log);
  /** Starting, finishing or discarding. */
  protected readonly busy = signal(false);

  /** Ticks every second while the page is open. */
  protected readonly tick = signal(this.state.now());
  protected readonly clock = computed(() => {
    const log = this.log();
    return log ? Fmt.clock(elapsedSeconds(log, this.tick())) : '';
  });
  /** A workout with a set in it can be finished. */
  protected readonly canFinish = computed(() => {
    const log = this.log();
    return log !== null && totalSets(log) > 0;
  });

  protected readonly today = computed(() => Fmt.headerDay(this.state.today()));

  private readonly finished = computed(() => (this.myLogs() ?? []).filter(isSubmitted));

  /** What this week's finished workouts add up to. */
  protected readonly week = computed<StatTile[]>(() => {
    const monday = startOfWeek(this.state.today());
    const logs = this.finished().filter(
      (l) => startOfWeek(localDateOfLocal(l.startedAt)) === monday,
    );
    const seconds = logs.reduce((sum, l) => sum + (l.durationSeconds ?? 0), 0);
    return [
      { value: String(logs.length), label: logs.length === 1 ? 'Workout' : 'Workouts' },
      { value: String(logs.reduce((sum, l) => sum + totalSets(l), 0)), label: 'Sets' },
      { value: `${Math.round(seconds / 60)} min`, label: 'Active time' },
    ];
  });

  protected readonly recent = computed<RecentRow[]>(() =>
    this.finished()
      .slice(0, RECENT)
      .map((l) => ({
        id: l.id,
        day: `${Fmt.day(localDateOfLocal(l.startedAt))} · ${Fmt.time(l.startedAt)}`,
        summary: [
          Fmt.count(l.entries.length, 'exercise'),
          Fmt.count(totalSets(l), 'set'),
          ...(l.durationSeconds ? [Fmt.duration(l.durationSeconds)] : []),
        ].join(' · '),
      })),
  );

  constructor() {
    const destroyRef = inject(DestroyRef);
    const timer = setInterval(() => this.tick.set(this.state.now()), CLOCK_MS);
    destroyRef.onDestroy(() => clearInterval(timer));

    // The clock runs only while this tab is open and in view.
    void this.resume();
    const onVisibility = () =>
      document.visibilityState === 'visible' ? void this.resume() : void this.pause();
    document.addEventListener('visibilitychange', onVisibility);
    destroyRef.onDestroy(() => {
      document.removeEventListener('visibilitychange', onVisibility);
      void this.pause();
    });
  }

  private async resume(): Promise<void> {
    const me = this.me();
    if (me) await this.state.run((app) => app.loggingService.resumeDraft(me, this.state.now()));
  }

  private async pause(): Promise<void> {
    const log = this.log();
    if (log) await this.state.run((app) => app.loggingService.pauseTimer(log.id, this.state.now()));
  }

  /** Starts a workout with the exercise picked first; nothing starts without one. */
  protected async start(): Promise<void> {
    const me = this.me();
    if (!me || this.busy()) return;
    const exercise = await this.editor.pick('First exercise');
    if (!exercise) return;
    this.busy.set(true);
    const log = await this.state.run(async (app) => {
      const started = await app.loggingService.startLog(me, this.state.now());
      return app.loggingService.addExercise(started.id, exercise);
    });
    this.busy.set(false);
    if (log) this.editor.aim(exercise);
  }

  /** Stops the clock, shares the workout and shows what it came to. */
  protected async finish(): Promise<void> {
    const log = this.log();
    if (!log || this.busy()) return;
    this.busy.set(true);
    const done = await this.state.run(
      (app) => app.loggingService.submit(log.id, this.state.now()),
      'Workout logged. Nice work.',
    );
    this.busy.set(false);
    if (done) await this.router.navigate(['/log', done.id]);
  }

  /** Throws the workout away at once, with Undo to carry on with it. */
  protected async discard(): Promise<void> {
    const log = this.log();
    const me = this.me();
    if (!log || !me || this.busy()) return;
    this.busy.set(true);
    const removed = await this.state.run((app) => app.loggingService.deleteLog(log.id, me));
    this.busy.set(false);
    if (!removed) return;
    this.state.toast('Workout discarded.', () => {
      void this.state.run((app) => app.loggingService.restoreLog(removed));
    });
  }
}
