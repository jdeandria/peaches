import { DistanceUnits, WeightUnits } from '../../../domain/core/units';
import { LoggableExercise } from '../../../domain/exercises/loggable';
import { UnitSystem } from '../../../domain/models/training';
import { SetLog } from '../../../domain/models/workout-log';
import { parseNumber } from '../../expressive/dial';
import { Fmt } from '../../format';

/** One set as entered, in display units; 0 means not entered. */
export interface SetDraft {
  /** Reps (reps track) or seconds (time track). */
  readonly value: number;
  /** Weight, for exercises that take a load. */
  readonly load: number;
  /** Distance (km/mi, or metres for swimming and rowing). */
  readonly distance: number;
  /** Minutes, for distance sets. */
  readonly minutes: number;
}

const round2 = (v: number) => Math.round(v * 100) / 100;
const plain = (v: number) => String(round2(v));
const twoDigits = (v: number) => String(v).padStart(2, '0');
/** Seconds as "0:45" or "1:30". */
const clockSeconds = (v: number) => `${Math.floor(v / 60)}:${twoDigits(Math.round(v) % 60)}`;
/** "1:30" as 90 seconds; a bare number is seconds. */
const parseSeconds = (text: string) => {
  const m = /^(\d+):([0-5]?\d)$/.exec(text.trim());
  if (m) return Number(m[1]) * 60 + Number(m[2]);
  const n = parseNumber(text);
  return n === null ? null : Math.round(n);
};
/** Minutes as "34" or "34:03". */
const clockMinutes = (v: number) => {
  const seconds = Math.round(v * 60);
  return seconds % 60 === 0 ? String(seconds / 60) : Fmt.clock(seconds);
};
/** "34:03" or "34.05" as minutes. */
const parseMinutes = (text: string) => {
  const m = /^(\d+):([0-5]?\d)$/.exec(text.trim());
  return m ? round2(Number(m[1]) + Number(m[2]) / 60) : parseNumber(text);
};
const whole = (text: string) => {
  const n = parseNumber(text);
  return n === null ? null : Math.round(n);
};

/** One number of a set, stepped with − and + or typed (see `Stepper`). */
export interface StepperSpec {
  readonly key: keyof SetDraft;
  readonly label: string;
  /** Shown beside the label: "kg", "km", "min". */
  readonly unit: string;
  readonly value: number;
  readonly step: number;
  readonly min: number;
  readonly max: number;
  /** The number alone, as it's typed; empty for one not entered. */
  readonly format: (v: number) => string;
  readonly parse: (text: string) => number | null;
}

/**
 * How one exercise's sets are shown, entered and stored: reps (with a
 * weight for exercises that take a load, in the Peach's units, stored as
 * kg), a time, or distance and time.
 */
export class SetFormat {
  readonly track: LoggableExercise['track'];
  readonly weighted: boolean;
  readonly weightUnit: string;
  /** Swimming and rowing count metres; travel on foot or wheels counts km or miles. */
  private readonly inMetres: boolean;
  readonly distanceUnit: string;

  constructor(
    exercise: Pick<LoggableExercise, 'track' | 'takesLoad' | 'distanceKind'>,
    readonly units: UnitSystem,
  ) {
    this.track = exercise.track;
    this.weighted = exercise.takesLoad && this.track === 'reps';
    this.weightUnit = WeightUnits.label(units);
    this.inMetres = exercise.distanceKind === 'swimRow' || exercise.distanceKind === null;
    this.distanceUnit = this.inMetres ? 'm' : DistanceUnits.label(units);
  }

  private readonly formatWeight = (v: number) => WeightUnits.format(v);
  private readonly formatDistance = (v: number) =>
    this.inMetres || !Number.isInteger(round2(v * 10)) ? plain(v) : v.toFixed(1);

  /** A stored set (or a fresh one) as entered values. */
  draft(set: SetLog | null): SetDraft {
    const seconds = this.track === 'distance' ? (set?.seconds ?? null) : null;
    return {
      value: set?.reps ?? set?.seconds ?? (this.track === 'time' ? 30 : 10),
      load:
        this.weighted && set?.loadKg != null
          ? WeightUnits.tidy(WeightUnits.toDisplay(set.loadKg, this.units))
          : 0,
      distance:
        set?.meters == null
          ? 0
          : this.inMetres
            ? set.meters
            : round2(DistanceUnits.toDisplay(set.meters, this.units)),
      minutes: seconds === null ? 0 : round2(seconds / 60),
    };
  }

  /** A set as stored, or null if nothing was entered. */
  toSet(d: SetDraft): SetLog | null {
    if (this.track === 'distance') {
      const meters =
        d.distance <= 0
          ? null
          : this.inMetres
            ? Math.round(d.distance)
            : DistanceUnits.toMeters(d.distance, this.units);
      const seconds = d.minutes <= 0 ? null : Math.round(d.minutes * 60);
      if (meters === null && seconds === null) return null;
      return { reps: null, loadKg: null, seconds, meters };
    }
    if (d.value <= 0) return null;
    if (this.track === 'time') return { reps: null, loadKg: null, seconds: d.value, meters: null };
    return {
      reps: d.value,
      loadKg: this.weighted && d.load > 0 ? WeightUnits.toKg(d.load, this.units) : null,
      seconds: null,
      meters: null,
    };
  }

  /** A set in a few characters: "8 × 60", "12 reps", "1:30", "5 km". */
  summary(s: SetDraft): string {
    switch (this.track) {
      case 'distance':
        if (s.distance > 0) return `${this.formatDistance(s.distance)} ${this.distanceUnit}`;
        return s.minutes > 0 ? `${clockMinutes(s.minutes)} min` : '–';
      case 'time':
        return clockSeconds(s.value);
      default:
        if (!this.weighted) return `${s.value} reps`;
        return s.load > 0 ? `${s.value} × ${this.formatWeight(s.load)}` : `${s.value} reps`;
    }
  }

  /** A set in full: "8 × 60 kg", "12 reps", "1:30", "5 km in 25 min". */
  describe(s: SetDraft): string {
    if (this.track === 'distance' && s.distance > 0 && s.minutes > 0) {
      return `${this.summary(s)} in ${clockMinutes(s.minutes)} min`;
    }
    const unit = this.weighted && s.load > 0 ? ` ${this.weightUnit}` : '';
    return `${this.summary(s)}${unit}`;
  }

  /** {@link describe} for a stored set. */
  describeSet(set: SetLog): string {
    return this.describe(this.draft(set));
  }

  /**
   * A set's numbers as steppers: reps and weight, a time, or distance and
   * time. The steps are the jumps people make between sets (a rep, a plate,
   * five seconds); anything else is typed.
   */
  steppers(s: SetDraft): StepperSpec[] {
    const blankZero = (format: (v: number) => string) => (v: number) => (v > 0 ? format(v) : '');
    switch (this.track) {
      case 'distance':
        return [
          {
            key: 'distance',
            label: 'Distance',
            unit: this.distanceUnit,
            value: s.distance,
            step: this.inMetres ? 100 : 0.5,
            min: 0,
            max: this.inMetres ? 99999 : 999,
            format: blankZero(this.formatDistance),
            parse: parseNumber,
          },
          {
            key: 'minutes',
            label: 'Time',
            unit: 'min',
            value: s.minutes,
            step: 1,
            min: 0,
            max: 9999,
            format: blankZero(clockMinutes),
            parse: parseMinutes,
          },
        ];
      case 'time':
        return [
          {
            key: 'value',
            label: 'Time',
            unit: 'min:sec',
            value: s.value,
            step: 5,
            min: 5,
            max: 21_600,
            format: clockSeconds,
            parse: parseSeconds,
          },
        ];
      default: {
        const reps: StepperSpec = {
          key: 'value',
          label: 'Reps',
          unit: '',
          value: s.value,
          step: 1,
          min: 1,
          max: 9999,
          format: String,
          parse: whole,
        };
        if (!this.weighted) return [reps];
        return [
          reps,
          {
            key: 'load',
            label: 'Weight',
            unit: this.weightUnit,
            value: s.load,
            step: WeightUnits.step(this.units),
            min: 0,
            max: 9999,
            format: blankZero(this.formatWeight),
            parse: parseNumber,
          },
        ];
      }
    }
  }
}
