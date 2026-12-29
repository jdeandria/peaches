import { ChangeDetectionStrategy, Component, input } from '@angular/core';

import { LocalDate } from '../../../domain/core/local-date';
import { WorkoutLog } from '../../../domain/models/workout-log';
import { LogEditor } from '../log/log-editor';
import { WorkoutTimeline } from '../log/workout-timeline';

/**
 * One more log on a day that has several (days logged before a day had
 * one log): its stretch of the day's timeline, edited like the rest.
 */
@Component({
  selector: 'pch-day-log',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [WorkoutTimeline],
  template: `<pch-workout-timeline [editor]="editor" [label]="label()" />`,
  styles: `
    :host {
      display: block;
    }
  `,
})
export class DayLog {
  readonly log = input.required<WorkoutLog>();
  readonly day = input.required<LocalDate>();
  /** What its list is called, apart from the day's other stretches. */
  readonly label = input.required<string>();

  protected readonly editor = new LogEditor(this.log, this.day);
}
