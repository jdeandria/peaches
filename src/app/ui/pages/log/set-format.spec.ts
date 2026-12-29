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

  it('gives each kind of set its dials', () => {
    const dials = (f: SetFormat) => f.dials(f.draft(null)).map((d) => [d.label, d.unit, d.step]);
    expect(dials(lift)).toEqual([
      ['Reps', 'reps', 1],
      ['Weight in kg', 'kg', 2.5],
    ]);
    expect(dials(pushUp)).toEqual([['Reps', 'reps', 1]]);
    expect(dials(plank)).toEqual([
      ['Minutes', 'min', 1],
      ['Seconds', 'sec', 5],
    ]);
    expect(dials(run)).toEqual([
      ['Distance in km', 'km', 0.1],
      ['Time in minutes', 'min', 1],
    ]);
    expect(dials(row)[0]).toEqual(['Distance in m', 'm', 50]);
    // What reads between two dials: 8 × 60, 1:30, 5 km in 25 min.
    expect([lift, pushUp, plank, run].map((f) => f.joiner)).toEqual(['×', null, ':', 'in']);
  });

  it('a dial changes its own number and leaves the rest of the set alone', () => {
    const set = lift.draft(setLog({ reps: 8, loadKg: 60 }));
    const [reps, load] = lift.dials(set);
    expect([reps.value, load.value]).toEqual([8, 60]);
    expect({ ...set, ...reps.patch(9, set) }).toMatchObject({ value: 9, load: 60 });
    expect({ ...set, ...load.patch(62.5, set) }).toMatchObject({ value: 8, load: 62.5 });

    // Minutes and seconds are two dials on one time, each keeping the other's part.
    const held = plank.draft(setLog({ seconds: 90 }));
    const [min, sec] = plank.dials(held);
    expect([min.value, sec.value, sec.format(5)]).toEqual([1, 30, '05']);
    expect(min.patch(2, held)).toEqual({ value: 150 });
    expect(sec.patch(45, held)).toEqual({ value: 105 });
    // Turned one after the other before the dials are redrawn, both count.
    const later = { ...held, ...min.patch(2, held) };
    expect(sec.patch(45, later)).toEqual({ value: 165 });
  });

  it('marks last time’s set on the dials', () => {
    const then = lift.draft(setLog({ reps: 8, loadKg: 60 }));
    expect(lift.dials(lift.draft(null), then).map((d) => d.ghost)).toEqual([8, 60]);
    expect(lift.dials(lift.draft(null)).map((d) => d.ghost)).toEqual([null, null]);
    const before = plank.draft(setLog({ seconds: 95 }));
    expect(plank.dials(plank.draft(null), before).map((d) => d.ghost)).toEqual([1, 35]);
    // No weight last time is nothing to mark.
    const bare = lift.draft(setLog({ reps: 12 }));
    expect(lift.dials(lift.draft(null), bare).map((d) => d.ghost)).toEqual([12, null]);
  });

  it('types a run’s time as a clock', () => {
    const [, minutes] = run.dials(run.draft(null));
    expect(minutes.format(34.05)).toBe('34:03');
    expect(minutes.format(25)).toBe('25');
    expect(minutes.parse('34:03')).toBe(34.05);
    expect(minutes.parse('25')).toBe(25);
    expect(minutes.parse('soon')).toBeNull();
  });
});
