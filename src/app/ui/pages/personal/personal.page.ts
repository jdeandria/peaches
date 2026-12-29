import { NgTemplateOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, input, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { MatButton } from '@angular/material/button';

import { WeightUnits } from '../../../domain/core/units';
import { addDays, LocalDate, localDateOfLocal, startOfWeek } from '../../../domain/core/local-date';
import { Peach } from '../../../domain/models/peach';
import { DistanceKind, ScoringCategory, SCORING_CATEGORIES } from '../../../domain/models/scoring';
import { UnitSystem } from '../../../domain/models/training';
import { isSubmitted, totalSets, WorkoutLog } from '../../../domain/models/workout-log';
import { MetricExtractor } from '../../../domain/services/metric-extractor';
import { AppState } from '../../../state/app-state';
import { APP_VERSION } from '../../../version';
import { ButtonGroup, ButtonGroupOption } from '../../expressive/button-group';
import { LoadingIndicator } from '../../expressive/loading-indicator';
import { ShapedAvatar } from '../../expressive/shaped-avatar';
import { WavyProgress } from '../../expressive/wavy-progress';
import { Fmt } from '../../format';
import { Installer } from '../../install/installer';
import { EmptyState } from '../../layout/empty-state';
import { ListCard } from '../../layout/list-card';
import { ListRow } from '../../layout/list-row';
import { Page } from '../../layout/page';
import { Section } from '../../layout/section';
import { Stagger } from '../../layout/stagger';
import { StatTile, StatTiles } from '../../layout/stat-tiles';
import { SwipeRow } from '../../layout/swipe-row';
import { personalRecords, weekOf, workoutsPerWeek } from './personal-stats';

export type PersonalView = 'stats' | 'history' | 'settings';

const VIEWS: readonly ButtonGroupOption<PersonalView>[] = [
  { value: 'stats', label: 'Stats' },
  { value: 'history', label: 'History' },
  { value: 'settings', label: 'Settings' },
];

const UNIT_OPTIONS: readonly ButtonGroupOption<UnitSystem>[] = [
  { value: 'metric', label: 'Metric' },
  { value: 'imperial', label: 'Imperial' },
];

interface LogRowView {
  readonly log: WorkoutLog;
  readonly submitted: boolean;
  readonly day: string;
  readonly names: string;
  readonly sets: number;
  /** The amount that sums the workout up: weight moved, else distance. */
  readonly headline: string | null;
}

interface WeekView {
  /** "This week", "Last week", "Oct 5 – 11". */
  readonly label: string;
  readonly rows: readonly LogRowView[];
}

/** Which total headlines a workout row, in order of preference. */
const HEADLINE_CATEGORIES: readonly ScoringCategory[] = [
  'weightMoved',
  'runWalk',
  'ride',
  'swimRow',
];

/** Workouts in the history before (and per) "Show more". */
const HISTORY_PAGE = 10;
/** How each distance record reads. */
const LONGEST: Readonly<Record<DistanceKind, string>> = {
  runWalk: 'Longest run or walk',
  ride: 'Longest ride',
  swimRow: 'Longest swim or row',
};

/** Heaviest lifts listed. */
const LIFT_RECORDS = 5;

/**
 * You: how your training is going (this week, recent weeks, personal
 * bests), every workout you've logged, and your settings. One view at a
 * time, kept in `?view=`.
 */
@Component({
  selector: 'pch-personal-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ButtonGroup,
    EmptyState,
    ListCard,
    ListRow,
    LoadingIndicator,
    MatButton,
    NgTemplateOutlet,
    Page,
    RouterLink,
    Section,
    ShapedAvatar,
    Stagger,
    StatTiles,
    SwipeRow,
    WavyProgress,
  ],
  templateUrl: './personal.page.html',
  styleUrl: './personal.page.scss',
})
export class PersonalPage {
  /** Query param: which view shows (`stats` when absent). */
  readonly view = input<string>();

  private readonly state = inject(AppState);
  private readonly router = inject(Router);
  protected readonly installer = inject(Installer);

  protected readonly version = APP_VERSION;
  protected readonly unitOptions = UNIT_OPTIONS;
  protected readonly views = VIEWS;
  protected readonly shown = computed<PersonalView>(
    () => VIEWS.find((v) => v.value === this.view())?.value ?? 'stats',
  );

  /** Switches views in place, keeping the choice in the URL for Back. */
  protected showView(view: PersonalView | null): void {
    if (!view) return;
    void this.router.navigate([], {
      queryParams: { view: view === 'stats' ? null : view },
      queryParamsHandling: 'merge',
      replaceUrl: true,
    });
  }

  protected readonly peach = computed(() => this.state.peach.value());
  /** True while the profile is still loading (as opposed to signed out). */
  protected readonly loading = computed(
    () => this.state.peachId() !== null && this.state.peach.value() === undefined,
  );

  /** "2 Crates": under the name, in place of a profile card. */
  protected readonly identityLine = computed(() =>
    Fmt.count(this.state.myCrates.value()?.length ?? 0, 'Crate'),
  );

  protected readonly logs = this.state.myLogs.value;
  private readonly thisWeek = computed(() => startOfWeek(this.state.today()));
  private readonly submitted = computed(() => (this.logs() ?? []).filter(isSubmitted));

  // ── Stats ────────────────────────────────────────────────────────────────

  /** Workouts, sets and active minutes since Monday. */
  protected readonly stats = computed(() => {
    const week = this.submitted().filter((l) => weekOf(l) === this.thisWeek());
    const sets = week.reduce((n, l) => n + totalSets(l), 0);
    const minutes = week.reduce((n, l) => n + MetricExtractor.extract(l).activeMinutes, 0);
    return [
      { value: String(week.length), label: week.length === 1 ? 'Workout' : 'Workouts' },
      { value: String(sets), label: sets === 1 ? 'Set' : 'Sets' },
      { value: String(Math.round(minutes)), label: 'Active min' },
    ];
  });

  /** This week at a glance: workouts, sets, active minutes, then what it adds up to. */
  protected readonly weekTiles = computed<StatTile[]>(() => [
    ...this.stats(),
    ...this.weekTotals().map((t) => ({ value: t.amount, label: t.label })),
  ]);

  /** What this week adds up to, per category (active minutes are in the tiles). */
  protected readonly weekTotals = computed(() => {
    const units = this.state.units();
    const week = this.submitted().filter((l) => weekOf(l) === this.thisWeek());
    const totals = this.state.app.scoring.totalsOf(week);
    return SCORING_CATEGORIES.filter((c) => c !== 'activeMinutes' && totals[c] > 0).map((c) => ({
      category: c,
      icon: Fmt.categoryIcon(c),
      label: Fmt.category(c),
      amount: Fmt.amount(c, totals[c], units),
    }));
  });

  /** Finished workouts per week, newest first, with a bar against the busiest week. */
  protected readonly weeks = computed(() => {
    const weeks = workoutsPerWeek(this.submitted(), this.thisWeek());
    const most = Math.max(1, ...weeks.map((w) => w.count));
    return weeks.map((w) => ({
      key: w.monday,
      label: this.weekLabel(w.monday),
      count: Fmt.count(w.count, 'workout'),
      fraction: w.count / most,
    }));
  });

  /** Personal bests, ready to show. */
  protected readonly records = computed(() => {
    const units = this.state.units();
    const { lifts, distances, reps } = personalRecords(this.submitted());
    const when = (on: Date) => Fmt.day(localDateOfLocal(on));
    return {
      lifts: lifts.slice(0, LIFT_RECORDS).map((r) => ({
        key: r.exerciseId,
        name: r.name,
        value: `${weight(r.loadKg, units)} × ${r.reps}`,
        when: when(r.on),
      })),
      singles: [
        ...distances.map((d) => ({
          key: d.kind,
          icon: Fmt.categoryIcon(d.kind),
          label: LONGEST[d.kind],
          value: Fmt.amount(d.kind, d.amount, units),
          when: when(d.on),
        })),
        ...(reps
          ? [
              {
                key: 'reps',
                icon: Fmt.categoryIcon('reps'),
                label: 'Most reps in a set',
                value: `${reps.reps} · ${reps.name}`,
                when: when(reps.on),
              },
            ]
          : []),
      ],
    };
  });

  // ── History ──────────────────────────────────────────────────────────────

  protected readonly historyShown = signal(HISTORY_PAGE);
  private readonly rows = computed<LogRowView[]>(() => {
    const units = this.state.units();
    return (this.logs() ?? []).map((log) => {
      const names = log.entries
        .slice(0, 3)
        .map((e) => e.exerciseName)
        .join(', ');
      const totals = MetricExtractor.extract(log);
      const lead = HEADLINE_CATEGORIES.find((c) => totals[c] > 0);
      const submitted = isSubmitted(log);
      return {
        log,
        submitted,
        day: submitted ? Fmt.day(localDateOfLocal(log.startedAt)) : 'In progress',
        names: names || 'Nothing logged yet',
        sets: totalSets(log),
        headline: lead ? Fmt.amount(lead, totals[lead], units) : null,
      };
    });
  });
  protected readonly moreHistory = computed(() => this.rows().length > this.historyShown());

  /** The history, a week to a heading, newest first. */
  protected readonly history = computed<WeekView[]>(() => {
    const weeks: { monday: LocalDate; rows: LogRowView[] }[] = [];
    for (const row of this.rows().slice(0, this.historyShown())) {
      const monday = row.submitted ? weekOf(row.log) : this.thisWeek();
      const week = weeks.at(-1);
      if (week && week.monday === monday) week.rows.push(row);
      else weeks.push({ monday, rows: [row] });
    }
    return weeks.map((w) => ({ label: this.weekLabel(w.monday), rows: w.rows }));
  });

  protected showMore(): void {
    this.historyShown.update((n) => n + HISTORY_PAGE);
  }

  /** Deletes a workout at once, with Undo to put it back. */
  protected async deleteLog(r: LogRowView): Promise<void> {
    const me = this.state.peachId();
    if (!me) return;
    const removed = await this.state.run((app) => app.loggingService.deleteLog(r.log.id, me));
    if (!removed) return;
    this.state.toast(
      r.submitted ? `Deleted ${r.day}’s workout.` : 'Discarded the workout in progress.',
      () => {
        void this.state.run((app) => app.loggingService.restoreLog(removed));
      },
    );
  }

  // ── Settings ─────────────────────────────────────────────────────────────

  async saveUnits(peach: Peach, units: UnitSystem | null): Promise<void> {
    if (units === null || units === peach.units) return;
    await this.state.run((app) => app.peaches.save({ ...peach, units }));
  }

  /** Signs out; the app goes to the sign-in screen. */
  protected signOut(): void {
    void this.state.run(() => this.state.auth.signOut());
  }

  /** "This week", "Last week" or "Oct 5 – 11". */
  private weekLabel(monday: LocalDate): string {
    const thisWeek = this.thisWeek();
    if (monday === thisWeek) return 'This week';
    if (monday === addDays(thisWeek, -7)) return 'Last week';
    return Fmt.week(monday);
  }
}

/** "100 kg", "225 lb". */
function weight(kg: number, units: UnitSystem): string {
  return `${WeightUnits.format(WeightUnits.toDisplay(kg, units))} ${WeightUnits.label(units)}`;
}
