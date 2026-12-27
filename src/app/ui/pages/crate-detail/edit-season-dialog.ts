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
import { MatSlider, MatSliderThumb } from '@angular/material/slider';

import { LocalDate } from '../../../domain/core/local-date';
import {
  isSeasonOpen,
  MAX_SEASON_WEEKS,
  Season,
  seasonEndDate,
} from '../../../domain/models/season';
import { AppState } from '../../../state/app-state';
import { ButtonGroup } from '../../expressive/button-group';
import { Fmt } from '../../format';
import { startWeekOptions } from './new-season-dialog';

export interface EditSeasonData {
  readonly season: Season;
  /** How many of its weeks have started: it can't get shorter than that. */
  readonly started: number;
  /** Whether I own the Crate, so can reset or delete the Season. */
  readonly owner: boolean;
}

/** What to do with the Season instead of editing it: each asks first. */
export type SeasonAction = 'reset' | 'delete';

/**
 * Changes a Season: its name; its length while it's open; and, until its
 * first week starts, when it starts. Who plays and the rules stay frozen.
 * Its Crate's owner can also reset or delete it: the dialog closes with the
 * {@link SeasonAction}.
 */
@Component({
  selector: 'pch-edit-season-dialog',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ButtonGroup,
    MatButton,
    MatDialogActions,
    MatDialogClose,
    MatDialogContent,
    MatDialogTitle,
    MatFormField,
    MatInput,
    MatLabel,
    MatSlider,
    MatSliderThumb,
  ],
  template: `<h2 mat-dialog-title>Edit Season</h2>
    <mat-dialog-content class="fields">
      <mat-form-field appearance="outline">
        <mat-label>Name</mat-label>
        <input matInput autocomplete="off" [value]="name()" (input)="onName($event)" />
      </mat-form-field>
      @if (canMove) {
        <p class="pch-body-large label" id="edit-season-start-label">Starts</p>
        <pch-button-group
          class="start"
          aria-labelledby="edit-season-start-label"
          [options]="startOptions"
          [selected]="startWeek()"
          (selectionChange)="onStart($event)"
        />
      }
      @if (open) {
        <p class="pch-body-large label" id="edit-season-length-label">
          Length: {{ weeks() }} {{ weeks() === 1 ? 'week' : 'weeks' }}
        </p>
        <p class="pch-body-medium muted dates">{{ dates() }}</p>
        @if (minWeeks < maxWeeks) {
          <mat-slider [min]="minWeeks" [max]="maxWeeks" step="1" discrete>
            <input
              matSliderThumb
              aria-labelledby="edit-season-length-label"
              [value]="weeks()"
              (valueChange)="weeks.set($event)"
            />
          </mat-slider>
        }
        <p class="pch-body-medium muted">
          Who plays and what workouts are worth stay as they were when the Season was scheduled.
        </p>
      }
      @if (data.owner) {
        <div class="danger">
          <button matButton type="button" [disabled]="busy()" (click)="ref.close('reset')">
            Reset Season
          </button>
          <button matButton type="button" [disabled]="busy()" (click)="ref.close('delete')">
            Delete Season
          </button>
        </div>
      }
    </mat-dialog-content>
    <mat-dialog-actions align="end">
      <button matButton type="button" mat-dialog-close [disabled]="busy()">Cancel</button>
      <button
        matButton="filled"
        type="button"
        [disabled]="busy() || !name().trim()"
        (click)="save()"
      >
        Save
      </button>
    </mat-dialog-actions>`,
  styles: `
    mat-dialog-content {
      display: flex;
      flex-direction: column;
    }
    /* Room for the first outlined field's floating label. */
    .fields.mat-mdc-dialog-content {
      padding-top: 8px;
    }
    .label {
      margin: 0 0 8px;
    }
    .start {
      margin-bottom: 16px;
    }
    mat-slider {
      margin-inline: 0;
    }
    .muted {
      margin: 8px 0 0;
      color: var(--mat-sys-on-surface-variant);
    }
    .danger {
      display: flex;
      flex-wrap: wrap;
      margin: 16px -12px 0;
      --mat-button-text-label-text-color: var(--mat-sys-error);
      --mat-button-text-state-layer-color: var(--mat-sys-error);
    }
    .dates {
      margin: 0;
    }
  `,
})
export class EditSeasonDialog {
  private readonly state = inject(AppState);
  protected readonly ref = inject(MatDialogRef<EditSeasonDialog>);
  protected readonly data = inject<EditSeasonData>(MAT_DIALOG_DATA);
  private readonly season = this.data.season;

  protected readonly open = isSeasonOpen(this.season);
  protected readonly canMove = this.open && this.data.started === 0;
  protected readonly startOptions = startWeekOptions(this.state.today());
  protected readonly minWeeks = Math.max(1, this.data.started);
  protected readonly maxWeeks = MAX_SEASON_WEEKS;

  readonly name = signal(this.season.name);
  readonly startWeek = signal(this.season.startWeek);
  readonly weeks = signal(this.season.weeks);
  readonly busy = signal(false);

  /** "Mon, Oct 19 – Sun, Nov 29": the days the Season will run. */
  protected readonly dates = computed(() => {
    const startWeek = this.startWeek();
    const end = seasonEndDate({ ...this.season, startWeek, weeks: this.weeks() });
    return `${Fmt.day(startWeek)} – ${Fmt.day(end)}`;
  });

  protected onName(event: Event): void {
    this.name.set((event.target as HTMLInputElement).value);
  }

  protected onStart(week: LocalDate | null): void {
    if (week) this.startWeek.set(week);
  }

  async save(): Promise<void> {
    const peachId = this.state.peachId();
    if (this.busy() || !peachId) return;
    this.busy.set(true);
    const season = await this.state.run((app) =>
      app.seasonService.updateSeason({
        seasonId: this.season.id,
        peachId,
        name: this.name(),
        startWeek: this.startWeek(),
        weeks: this.weeks(),
        now: this.state.now(),
      }),
    );
    // Opens a week it now starts with, and commits plans to its new weeks.
    if (season) await this.state.syncSeasons();
    this.busy.set(false);
    if (season) this.ref.close(season);
  }
}
