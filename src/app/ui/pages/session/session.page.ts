import {
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  inject,
  input,
  linkedSignal,
  signal,
} from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { MatButton } from '@angular/material/button';

import {
  addDays,
  LocalDate,
  localDateOfLocal,
  parseLocalDate,
} from '../../../domain/core/local-date';
import { totalSets, WorkoutLog } from '../../../domain/models/workout-log';
import { AppState } from '../../../state/app-state';
import { LoadingIndicator } from '../../expressive/loading-indicator';
import { Fmt } from '../../format';
import { DayStrip } from '../../layout/day-strip';
import { Page } from '../../layout/page';
import { LogEditor } from '../log/log-editor';
import { WorkoutTimeline } from '../log/workout-timeline';
import { DayLog } from './day-log';

/** How often "resting since the last set" ticks. */
const CLOCK_MS = 1000;
/** The date strip always reaches back this far. */
const DAYS_BACK = 13;
/** And never further than this, however old the first workout. */
const MOST_DAYS_BACK = 182;

/**
 * The Workout tab: one screen, a day at a time.
 *
 * A strip of days runs across the top, today picked when the tab opens.
 * Under it is that day's timeline: each exercise with the time it was
 * started and its sets. Any day is logged the same way: add an exercise,
 * log its sets on the dials, tap anything to change it. There is nothing
 * to start or finish; what's logged is shared with your Crates as it goes.
 */
@Component({
  selector: 'pch-session-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DayLog, DayStrip, LoadingIndicator, MatButton, Page, WorkoutTimeline],
  templateUrl: './session.page.html',
  styleUrl: './session.page.scss',
})
export class SessionPage {
  /** Query param: the day shown, as `yyyy-MM-dd`. Today without one. */
  readonly day = input<string>();

  private readonly state = inject(AppState);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);

  private readonly me = this.state.peachId;
  private readonly myLogs = this.state.myLogs.value;

  protected readonly loading = computed(() => this.myLogs() === undefined);

  /** Ticks every second while the page is open. */
  protected readonly tick = signal(this.state.now());

  protected readonly today = this.state.today;

  /** Where the strip starts: a fortnight back, or at the first workout. */
  protected readonly firstDay = computed<LocalDate>(() => {
    const today = this.today();
    const oldest = (this.myLogs() ?? []).reduce<LocalDate>(
      (min, l) => {
        const day = localDateOfLocal(l.startedAt);
        return day < min ? day : min;
      },
      addDays(today, -DAYS_BACK),
    );
    const limit = addDays(today, -MOST_DAYS_BACK);
    return oldest < limit ? limit : oldest;
  });

  /** The day picked on the strip; null follows today, midnight included. */
  private readonly picked = linkedSignal<LocalDate | null>(() => {
    const param = this.day();
    try {
      return param ? parseLocalDate(param) : null;
    } catch {
      return null;
    }
  });
  /** The day whose timeline is shown. */
  protected readonly date = computed<LocalDate>(() => {
    const picked = this.picked();
    return picked && picked >= this.firstDay() && picked < this.today() ? picked : this.today();
  });
  protected readonly isToday = computed(() => this.date() === this.today());

  /** Days with something logged: marked on the strip. */
  protected readonly marked = computed(
    () => new Set((this.myLogs() ?? []).map((l) => localDateOfLocal(l.startedAt))),
  );
  /** What's logged on the day shown, earliest first. A day has one log, as a rule. */
  private readonly dayLogs = computed(() =>
    (this.myLogs() ?? [])
      .filter((l) => localDateOfLocal(l.startedAt) === this.date())
      .sort((a, b) => a.startedAt.getTime() - b.startedAt.getTime()),
  );
  /** Logs of the day before its last, on a day that has several. */
  protected readonly earlier = computed(() => this.dayLogs().slice(0, -1));
  /** The day's log, which what's added goes to; null until something is. */
  protected readonly log = computed<WorkoutLog | null>(() => this.dayLogs().at(-1) ?? null);
  protected readonly editor = new LogEditor(this.log, this.date);

  /** "Today", "Yesterday", or the day in full. */
  protected readonly dayTitle = computed(() => {
    const day = this.date();
    if (day === this.today()) return 'Today';
    return day === addDays(this.today(), -1) ? 'Yesterday' : Fmt.headerDay(day);
  });
  /** Under it: the date where the title doesn't say, and what the day holds. */
  protected readonly daySummary = computed(() => {
    const logs = this.dayLogs();
    const named = this.dayTitle() !== Fmt.headerDay(this.date());
    const minutes = Math.round(logs.reduce((sum, l) => sum + l.durationSeconds, 0) / 60);
    return [
      ...(named ? [Fmt.headerDay(this.date())] : []),
      ...(logs.length > 0
        ? [
            Fmt.count(
              logs.reduce((sum, l) => sum + l.entries.length, 0),
              'exercise',
            ),
            Fmt.count(
              logs.reduce((sum, l) => sum + totalSets(l), 0),
              'set',
            ),
            ...(minutes > 0 ? [`${minutes} min`] : []),
          ]
        : // Today says so with its prompt.
          this.isToday()
          ? []
          : ['Nothing logged']),
    ].join(' · ');
  });
  /** Nothing on the day, and nothing being added to it. */
  protected readonly blank = computed(() => this.dayLogs().length === 0 && !this.editor.view());

  constructor() {
    const timer = setInterval(() => this.tick.set(this.state.now()), CLOCK_MS);
    inject(DestroyRef).onDestroy(() => clearInterval(timer));
    void this.settle();
  }

  /**
   * Workouts used to be started and finished. One left unfinished is
   * shared as it stands, so it sits on its day like everything else.
   */
  private async settle(): Promise<void> {
    const me = this.me();
    if (me) await this.state.run((app) => app.loggingService.settleDrafts(me, this.state.now()));
  }

  /** Shows another day's timeline; the address keeps it, so Back returns to it. */
  protected pick(day: LocalDate): void {
    const picked = day === this.today() ? null : day;
    this.picked.set(picked);
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { day: picked },
      queryParamsHandling: 'merge',
      replaceUrl: true,
    });
  }
}
