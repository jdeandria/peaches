import { setLog } from '../../../domain/models/workout-log';
import { SetFormat } from './set-format';

describe('SetFormat', () => {
  const lift = new SetFormat({ track: 'reps', takesLoad: true, distanceKind: null }, 'metric');
  const pushUp = new SetFormat({ track: 'reps', takesLoad: false, distanceKind: null }, 'metric');
  const plank = new SetFormat({ track: 'time', takesLoad: false, distanceKind: null }, 'metric');
  const run = new SetFormat(
    { track: 'distance', takesLoad: false, distanceKind: 'runWalk' },
    'metric',
  );
  const row = new SetFormat(
    { track: 'distance', takesLoad: false, distanceKind: 'swimRow' },
    'metric',
  );

  it('describes a set the way it is logged', () => {
    expect(lift.describeSet(setLog({ reps: 8, loadKg: 60 }))).toBe('8 × 60 kg');
    expect(lift.describeSet(setLog({ reps: 8 }))).toBe('8 reps');
    expect(pushUp.describeSet(setLog({ reps: 20 }))).toBe('20 reps');
    expect(plank.describeSet(setLog({ seconds: 90 }))).toBe('1:30');
    expect(run.describeSet(setLog({ meters: 5000, seconds: 1500 }))).toBe('5.0 km in 25 min');
    expect(run.describeSet(setLog({ meters: 5000 }))).toBe('5.0 km');
    expect(run.describeSet(setLog({ seconds: 2043 }))).toBe('34:03 min');
    expect(row.describeSet(setLog({ meters: 2000, seconds: 480 }))).toBe('2000 m in 8 min');
  });

  it('turns what was entered into a stored set, and back', () => {
    const set = setLog({ reps: 5, loadKg: 102.5 });
    expect(lift.toSet(lift.draft(set))).toEqual(set);
    expect(plank.toSet(plank.draft(setLog({ seconds: 45 })))).toEqual(setLog({ seconds: 45 }));
    const ran = setLog({ meters: 5000, seconds: 1500 });
    expect(run.toSet(run.draft(ran))).toEqual(ran);
    // Pounds in, kilograms stored.
    const imperial = new SetFormat(
      { track: 'reps', takesLoad: true, distanceKind: null },
      'imperial',
    );
    expect(imperial.toSet({ value: 5, load: 225, distance: 0, minutes: 0 })?.loadKg).toBeCloseTo(
      102.06,
      2,
    );
    // Nothing entered is no set.
    expect(lift.toSet({ value: 0, load: 60, distance: 0, minutes: 0 })).toBeNull();
    expect(run.toSet({ value: 0, load: 0, distance: 0, minutes: 0 })).toBeNull();
    // Without a weight, a lift is its reps.
    expect(lift.toSet({ value: 12, load: 0, distance: 0, minutes: 0 })).toEqual(
      setLog({ reps: 12 }),
    );
  });

  it('starts a fresh set from sensible numbers', () => {
    expect(lift.draft(null)).toEqual({ value: 10, load: 0, distance: 0, minutes: 0 });
    expect(plank.draft(null).value).toBe(30);
    expect(run.draft(null)).toMatchObject({ distance: 0, minutes: 0 });
  });

  it('gives each kind of set its steppers', () => {
    const labels = (f: SetFormat) =>
      f.steppers(f.draft(null)).map((s) => [s.label, s.unit, s.step]);
    expect(labels(lift)).toEqual([
      ['Reps', '', 1],
      ['Weight', 'kg', 2.5],
    ]);
    expect(labels(pushUp)).toEqual([['Reps', '', 1]]);
    expect(labels(plank)).toEqual([['Time', 'min:sec', 5]]);
    expect(labels(run)).toEqual([
      ['Distance', 'km', 0.5],
      ['Time', 'min', 1],
    ]);
    expect(labels(row)[0]).toEqual(['Distance', 'm', 100]);
  });

  it('types times as clocks', () => {
    const [time] = plank.steppers(plank.draft(setLog({ seconds: 90 })));
    expect(time.format(90)).toBe('1:30');
    expect(time.parse('2:05')).toBe(125);
    expect(time.parse('75')).toBe(75);
    expect(time.parse('soon')).toBeNull();
    const [, minutes] = run.steppers(run.draft(null));
    expect(minutes.format(0)).toBe('');
    expect(minutes.format(34.05)).toBe('34:03');
    expect(minutes.parse('34:03')).toBe(34.05);
    expect(minutes.parse('25')).toBe(25);
  });
});
