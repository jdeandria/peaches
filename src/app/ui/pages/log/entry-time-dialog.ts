import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { MatButton } from '@angular/material/button';
import {
  MAT_DIALOG_DATA,
  MatDialogActions,
  MatDialogClose,
  MatDialogContent,
  MatDialogRef,
  MatDialogTitle,
} from '@angular/material/dialog';
import { MatFormField, MatLabel } from '@angular/material/form-field';
import { MatInput } from '@angular/material/input';

import { LocalDate } from '../../../domain/core/local-date';

export interface EntryTimeData {
  readonly exerciseName: string;
  /** The day the exercise is on, which doesn't change. */
  readonly day: LocalDate;
  /** When it started, if it says. */
  readonly at: Date | null;
}

const pad = (n: number) => String(n).padStart(2, '0');

/**
 * Corrects when an exercise was started: a time of day, on the day it's
 * logged on, in the device's zone. Closes with the new time.
 */
@Component({
  selector: 'pch-entry-time-dialog',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    MatButton,
    MatDialogActions,
    MatDialogClose,
    MatDialogContent,
    MatDialogTitle,
    MatFormField,
    MatInput,
    MatLabel,
  ],
  template: `<h2 mat-dialog-title>{{ data.exerciseName }}</h2>
    <form (submit)="$event.preventDefault(); done()">
      <mat-dialog-content class="fields">
        <mat-form-field appearance="outline">
          <mat-label>Started at</mat-label>
          <input
            matInput
            type="time"
            cdkFocusInitial
            [value]="time()"
            (input)="time.set($any($event.target).value)"
          />
        </mat-form-field>
      </mat-dialog-content>
      <mat-dialog-actions align="end">
        <button matButton type="button" mat-dialog-close>Cancel</button>
        <button matButton="filled" type="submit" [disabled]="!result()">Save</button>
      </mat-dialog-actions>
    </form>`,
  styles: `
    .fields.mat-mdc-dialog-content {
      padding-top: 8px;
    }
    mat-form-field {
      width: 100%;
    }
  `,
})
export class EntryTimeDialog {
  private readonly ref = inject<MatDialogRef<EntryTimeDialog, Date>>(MatDialogRef);
  protected readonly data = inject<EntryTimeData>(MAT_DIALOG_DATA);

  readonly time = signal(
    this.data.at ? `${pad(this.data.at.getHours())}:${pad(this.data.at.getMinutes())}` : '',
  );

  /** The time picked, on the exercise's day; null while there isn't one. */
  protected readonly result = computed<Date | null>(() => {
    const at = new Date(`${this.data.day}T${this.time()}`);
    if (!/^\d\d:\d\d/.test(this.time()) || Number.isNaN(at.getTime())) return null;
    // The same minute keeps the seconds it had.
    const was = this.data.at;
    const same = was && Math.floor(at.getTime() / 60_000) === Math.floor(was.getTime() / 60_000);
    return same ? was : at;
  });

  done(): void {
    const result = this.result();
    if (result) this.ref.close(result);
  }
}
