import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  input,
  signal,
} from '@angular/core';
import { Router } from '@angular/router';
import { MatButton, MatIconButton } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { MatTooltip } from '@angular/material/tooltip';
import { firstValueFrom } from 'rxjs';

import { localDateOfLocal } from '../../../domain/core/local-date';
import { CategoryWeights, SCORING_CATEGORIES } from '../../../domain/models/scoring';
import { isSubmitted, WorkoutLog } from '../../../domain/models/workout-log';
import { MetricExtractor } from '../../../domain/services/metric-extractor';
import { AppState } from '../../../state/app-state';
import { LoadingIndicator } from '../../expressive/loading-indicator';
import { Fmt } from '../../format';
import { EmptyState } from '../../layout/empty-state';
import { Page } from '../../layout/page';
import { Section } from '../../layout/section';
import { Stagger } from '../../layout/stagger';
import { StatTile, StatTiles } from '../../layout/stat-tiles';
import { DisputeCard } from '../workout/dispute-card';
import { LogDetailsData, LogDetailsDialog, LogDetailsResult } from './log-details-dialog';
import { LogEditor } from './log-editor';
import { SetComposer } from './set-composer';
import { WorkoutTimeline } from './workout-timeline';

/**
 * One of your finished workouts: what it added up to, what it's worth in
 * each Crate, and its timeline. It stays yours to correct: tap a set to
 * change it, swipe one away, add a set or an exercise, or fix when it
 * happened and how long it took. Every change is shared again at once.
 *
 * A workout still under way lives on the Workout tab, so its id leads there.
 */
@Component({
  selector: 'pch-log-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    DisputeCard,
    EmptyState,
    LoadingIndicator,
    MatButton,
    MatIconButton,
    MatTooltip,
    Page,
    Section,
    SetComposer,
    Stagger,
    StatTiles,
    WorkoutTimeline,
  ],
  templateUrl: './log.page.html',
  styleUrl: './log.page.scss',
})
export class LogPage {
  /** Route param: the workout. */
  readonly logId = input.required<string>();

  private readonly state = inject(AppState);
  private readonly dialog = inject(MatDialog);
  private readonly router = inject(Router);

  protected readonly busy = signal(false);
  protected readonly units = this.state.units;

  private readonly me = this.state.peachId;
  private readonly live = this.state.watch(
    () => this.logId(),
    (id, app) => app.logs.watch(id),
  );
  protected readonly log = computed<WorkoutLog | null>(() => this.live.value() ?? null);
  protected readonly loading = computed(
    () => this.live.value() === undefined && !this.live.error(),
  );
  protected readonly mine = computed(() => this.log()?.peachId === this.me());
  protected readonly editor = new LogEditor(this.log);

  protected readonly title = computed(() => {
    const log = this.log();
    return log ? Fmt.day(localDateOfLocal(log.startedAt)) : 'Workout';
  });

  protected readonly subtitle = computed(() => {
    const log = this.log();
    return log ? `${Fmt.time(log.startedAt)}${log.notes ? ` · ${log.notes}` : ''}` : '';
  });

  /** What the log adds up to, per category. */
  protected readonly totals = computed(() => {
    const log = this.log();
    if (!log || log.entries.length === 0) return [];
    const totals = MetricExtractor.extract(log);
    const units = this.state.units();
    return SCORING_CATEGORIES.filter((c) => totals[c] > 0).map((c) => ({
      category: c,
      icon: Fmt.categoryIcon(c),
      label: Fmt.category(c),
      amount: Fmt.amount(c, totals[c], units),
    }));
  });

  /** The numbers at a glance: how long it took (once finished), then what it adds up to. */
  protected readonly tiles = computed<StatTile[]>(() => [
    { value: Fmt.clock(this.log()?.durationSeconds ?? 0), label: 'Session time' },
    ...this.totals().map((t) => ({ value: t.amount, label: t.label })),
  ]);

  /**
   * This week's matchups: the Season's weights, for points per Crate.
   */
  private readonly boards = this.state.query(
    () => {
      const me = this.me();
      const open = this.state.myMatchups.value()?.filter((m) => m.status === 'inProgress');
      return me && open ? { me, ids: open.map((m) => m.id) } : undefined;
    },
    async ({ me, ids }, app) => {
      const boards = await Promise.all(ids.map((id) => app.seasonService.board(id)));
      return boards.flatMap((b) => {
        if (!b) return [];
        const side = b.home.peachId === me ? b.home : b.away;
        return side ? [{ crate: b.crate, weights: b.season.rules.weights }] : [];
      });
    },
  );

  /** Points this log is worth in each Crate with a week under way. */
  protected readonly cratePoints = computed(() => {
    const log = this.log();
    if (!log || log.entries.length === 0) return [];
    return (this.boards.value() ?? []).map(({ crate, weights }) => ({
      name: crate.name,
      points: Fmt.points(this.pointsIn(log, weights)),
    }));
  });

  /** Disputes crate-mates raised about this log, in every Crate it is shared with. */
  private readonly disputeQuery = this.state.query(
    () => {
      const log = this.log();
      return log && isSubmitted(log) && this.mine() ? log : undefined;
    },
    async (log, app) => {
      const lists = await Promise.all(
        log.sharedWith.map(async (crateId) =>
          (await app.disputeService.views(crateId, [log])).map((view) => ({ crateId, view })),
        ),
      );
      const disputes = lists.flat();
      const ids = [...new Set(disputes.map((d) => d.view.dispute.openedBy))];
      const names = new Map((await app.peaches.getByIds(ids)).map((p) => [p.id, p.displayName]));
      return { disputes, names };
    },
  );
  protected readonly disputes = computed(() => this.disputeQuery.value()?.disputes ?? []);
  protected readonly disputeNames = computed(
    () => this.disputeQuery.value()?.names ?? new Map<string, string>(),
  );
  protected crateName(id: string): string {
    return this.state.myCrates.value()?.find((c) => c.id === id)?.name ?? 'a Crate';
  }

  constructor() {
    // Still under way: it's logged on the Workout tab.
    effect(() => {
      const log = this.log();
      if (log && this.mine() && !isSubmitted(log)) {
        void this.router.navigate(['/'], { replaceUrl: true });
      }
    });
  }

  private pointsIn(log: WorkoutLog, weights: CategoryWeights): number {
    return this.state.app.scoring.scoreLog(log, weights).total;
  }

  /** Deletes this finished workout, with Undo, and goes back. */
  protected async deleteWorkout(): Promise<void> {
    const log = this.log();
    const me = this.me();
    if (!log || !me || this.busy()) return;
    const day = this.title();
    const removed = await this.state.run((app) => app.loggingService.deleteLog(log.id, me));
    if (!removed) return;
    this.state.toast(`Deleted ${day}’s workout.`, () => {
      void this.state.run((app) => app.loggingService.restoreLog(removed));
    });
    await this.router.navigate(['/'], { replaceUrl: true });
  }

  /** Corrects when the workout happened, how long it took, and its notes. */
  protected async editDetails(): Promise<void> {
    const log = this.log();
    if (!log) return;
    const ref = this.dialog.open<LogDetailsDialog, LogDetailsData, LogDetailsResult>(
      LogDetailsDialog,
      { data: { log }, width: '420px', maxWidth: 'calc(100vw - 32px)' },
    );
    const details = await firstValueFrom(ref.afterClosed());
    if (!details) return;
    await this.state.run(
      (app) => app.loggingService.editDetails(log.id, details, this.state.now()),
      'Workout updated.',
    );
  }
}
