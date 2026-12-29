import { STANDARD_CATALOG_VERSION, STANDARD_EXERCISES } from './catalog-data';
import {
  allMuscles,
  Exercise,
  exerciseFromJson,
  exerciseToJson,
  isBodyweight,
  isPerformableWith,
  regionsOf,
  takesLoad,
} from './exercise';
import { ExerciseCatalog, searchRank } from './exercise-catalog';
import {
  EQUIPMENT,
  isCore,
  isLoadEquipment,
  isPull,
  isPush,
  JOINT_STRESSES,
  LATERALITIES,
  MEASUREMENT_TYPES,
  MECHANICS,
  MODALITIES,
  MOVEMENT_PATTERNS,
  MovementPattern,
  MUSCLE_GROUPS,
  regionOf,
} from './taxonomy';

describe('standard catalog integrity', () => {
  const catalog = ExerciseCatalog.standard();

  it('is large', () => {
    expect(catalog.length).toBeGreaterThanOrEqual(400);
  });

  it('ships the 469 exercises of catalog version 2', () => {
    expect(catalog.length).toBe(469);
    expect(STANDARD_EXERCISES.length).toBe(469);
    expect(catalog.version).toBe(STANDARD_CATALOG_VERSION);
    expect(STANDARD_CATALOG_VERSION).toBe(2);
  });

  it('is a shared instance', () => {
    expect(ExerciseCatalog.standard()).toBe(catalog);
  });

  it('ids are unique, kebab-case slugs', () => {
    const ids = catalog.all.map((e) => e.id);
    expect(new Set(ids).size).toBe(ids.length);
    const slug = /^[a-z0-9]+(-[a-z0-9]+)*$/;
    for (const id of ids) expect(slug.test(id), `${id} is not a slug`).toBe(true);
  });

  it('names are unique', () => {
    const names = catalog.all.map((e) => e.name.toLowerCase());
    expect(new Set(names).size).toBe(names.length);
  });

  it('every exercise names at least one primary muscle', () => {
    for (const e of catalog.all) expect(e.primaryMuscles.length, e.id).toBeGreaterThan(0);
  });

  it('primary and secondary muscles do not overlap', () => {
    for (const e of catalog.all) {
      const overlap = e.primaryMuscles.filter((m) => e.secondaryMuscles.includes(m));
      expect(overlap, e.id).toEqual([]);
    }
  });

  it('every field holds a known taxonomy value', () => {
    for (const e of catalog.all) {
      expect(MOVEMENT_PATTERNS, e.id).toContain(e.pattern);
      expect(MODALITIES, e.id).toContain(e.modality);
      expect(MEASUREMENT_TYPES, e.id).toContain(e.measurement);
      expect(MECHANICS, e.id).toContain(e.mechanics);
      expect(LATERALITIES, e.id).toContain(e.laterality);
      for (const m of allMuscles(e)) expect(MUSCLE_GROUPS, e.id).toContain(m);
      for (const q of e.equipment) expect(EQUIPMENT, e.id).toContain(q);
      for (const j of e.jointStress) expect(JOINT_STRESSES, e.id).toContain(j);
      expect(Number.isInteger(e.difficulty), e.id).toBe(true);
      expect(e.difficulty, e.id).toBeGreaterThanOrEqual(1);
      expect(e.difficulty, e.id).toBeLessThanOrEqual(5);
      expect(e.met, e.id).toBeGreaterThan(0);
    }
  });

  it('every movement pattern is represented', () => {
    for (const pattern of MOVEMENT_PATTERNS) {
      expect(catalog.withPattern(pattern).length, pattern).toBeGreaterThan(0);
    }
  });

  it('every main pattern has bodyweight options at difficulty <= 2', () => {
    const mainPatterns: MovementPattern[] = [
      'squat',
      'hinge',
      'lunge',
      'horizontalPush',
      'horizontalPull',
      'antiExtension',
      'rotation',
      'antiLateralFlexion',
      'coreFlexion',
      'plyometric',
      'locomotion',
      'mobility',
      'stretch',
    ];
    for (const pattern of mainPatterns) {
      const easyBodyweight = catalog
        .withPattern(pattern)
        .filter((e) => isBodyweight(e) && e.difficulty <= 2);
      expect(easyBodyweight.length, pattern).toBeGreaterThan(0);
    }
  });

  it('warm-up and cool-down patterns use matching modalities', () => {
    for (const e of catalog.withPattern('mobility')) expect(e.modality, e.id).toBe('mobility');
    for (const e of catalog.withPattern('stretch')) {
      expect(e.modality, e.id).toBe('flexibility');
      expect(e.measurement, e.id).toBe('duration');
    }
  });

  it('locomotion is always conditioning work', () => {
    for (const e of catalog.withPattern('locomotion')) {
      expect(e.modality, e.id).toBe('conditioning');
      expect(e.measurement, e.id).not.toBe('loadedReps');
    }
  });

  it('loaded exercises require equipment', () => {
    for (const e of catalog.all) {
      if (e.measurement === 'loadedReps') expect(e.equipment.length, e.id).toBeGreaterThan(0);
    }
  });

  it('isolation mechanics only appear in accessory-style patterns', () => {
    const allowed: MovementPattern[] = [
      'isolation',
      'horizontalPull',
      'verticalPull',
      'antiLateralFlexion',
    ];
    for (const e of catalog.all) {
      if (e.mechanics === 'isolation') expect(allowed, e.id).toContain(e.pattern);
    }
  });

  it('progression families link at least two exercises', () => {
    const counts = new Map<string, number>();
    for (const e of catalog.all) {
      if (e.family !== null) counts.set(e.family, (counts.get(e.family) ?? 0) + 1);
    }
    expect(counts.size).toBeGreaterThan(0);
    for (const [family, n] of counts) expect(n, family).toBeGreaterThanOrEqual(2);
    for (const family of counts.keys()) {
      expect(catalog.inFamily(family).length).toBe(counts.get(family));
    }
  });

  it('optional fields use null, never undefined', () => {
    for (const e of catalog.all) {
      expect(e.family === undefined, e.id).toBe(false);
      expect(e.cues === undefined, e.id).toBe(false);
    }
  });

  it('every exercise round-trips through JSON', () => {
    for (const e of catalog.all) {
      const json = exerciseToJson(e);
      const copy = exerciseFromJson(JSON.parse(JSON.stringify(json)));
      expect(exerciseToJson(copy), e.id).toEqual(json);
      expect(copy, e.id).toEqual(e);
    }
  });
});

describe('Exercise helpers', () => {
  const catalog = ExerciseCatalog.standard();

  it('derive bodyweight, regions and muscles', () => {
    const pushUp = catalog.require('bw-push-up');
    expect(isBodyweight(pushUp)).toBe(true);
    expect(regionsOf(pushUp).has('upper')).toBe(true);
    expect(allMuscles(pushUp).size).toBe(
      new Set([...pushUp.primaryMuscles, ...pushUp.secondaryMuscles]).size,
    );
    expect(isBodyweight(catalog.require('db-farmer-carry'))).toBe(false);
  });

  it('isPerformableWith needs every listed piece of equipment', () => {
    const e = catalog.all.find((x) => x.equipment.length >= 2)!;
    expect(isPerformableWith(e, new Set(e.equipment))).toBe(true);
    expect(isPerformableWith(e, new Set(e.equipment.slice(1)))).toBe(false);
    expect(isPerformableWith(catalog.require('bw-push-up'), new Set())).toBe(true);
  });

  it('takesLoad follows the load-bearing equipment classification', () => {
    for (const e of catalog.all) {
      expect(takesLoad(e), e.id).toBe(
        e.measurement === 'loadedReps' || e.equipment.some(isLoadEquipment),
      );
    }
    expect(isLoadEquipment('resistanceBand')).toBe(false);
    expect(isLoadEquipment('suspensionTrainer')).toBe(false);
    expect(isLoadEquipment('sandbag')).toBe(true);
  });

  it('pattern and region predicates', () => {
    expect(isPush('horizontalPush') && isPush('verticalPush')).toBe(true);
    expect(isPull('horizontalPull') && isPull('verticalPull')).toBe(true);
    expect(isCore('antiLateralFlexion')).toBe(true);
    expect(isCore('carry')).toBe(false);
    expect(regionOf('lowerBack')).toBe('core');
    expect(regionOf('fullBody')).toBe('systemic');
    for (const m of MUSCLE_GROUPS) expect(regionOf(m), m).toBeDefined();
  });

  it('fromJson applies defaults and drops unknown list entries', () => {
    const e = exerciseFromJson({
      id: 'x-test',
      name: 'Test',
      pattern: 'squat',
      primaryMuscles: ['quadriceps', 'tentacles'],
      modality: 'strength',
      measurement: 'reps',
      equipment: ['dumbbell', 'jetpack'],
      mechanics: 'quantum',
    });
    expect(e.primaryMuscles).toEqual(['quadriceps']);
    expect(e.equipment).toEqual(['dumbbell']);
    expect(e.mechanics).toBe('compound');
    expect(e.laterality).toBe('bilateral');
    expect(e.difficulty).toBe(2);
    expect(e.met).toBe(5);
    expect(e.family).toBeNull();
    expect(e.cues).toBeNull();
    expect(e.aliases).toEqual([]);
  });

  it('fromJson rejects an unknown pattern (no safe fallback)', () => {
    expect(() =>
      exerciseFromJson({
        id: 'x',
        name: 'x',
        pattern: 'teleport',
        primaryMuscles: [],
        modality: 'strength',
        measurement: 'reps',
      }),
    ).toThrow();
  });
});

describe('ExerciseCatalog queries', () => {
  const catalog = ExerciseCatalog.standard();

  it('byId and require', () => {
    expect(catalog.byId('bw-push-up')?.name).toBe('Push Up');
    expect(catalog.byId('nope')).toBeUndefined();
    expect(() => catalog.require('nope')).toThrow(RangeError);
  });

  it('byIds drops unknown ids', () => {
    const found = catalog.byIds(['bw-push-up', 'ghost', 'bw-air-squat']);
    expect(found.map((e) => e.id)).toEqual(['bw-push-up', 'bw-air-squat']);
  });

  it('performableWith filters by equipment', () => {
    const bodyweightOnly = catalog.performableWith(new Set());
    expect(bodyweightOnly.every(isBodyweight)).toBe(true);
    const withDumbbells = catalog.performableWith(new Set(['dumbbell']));
    expect(withDumbbells.length).toBeGreaterThan(bodyweightOnly.length);
    expect(withDumbbells.some((e) => e.equipment.includes('barbell'))).toBe(false);
  });

  it('withModality filters by modality', () => {
    const power = catalog.withModality('power');
    expect(power.length).toBeGreaterThan(0);
    expect(power.every((e) => e.modality === 'power')).toBe(true);
  });

  it('search matches names and aliases case-insensitively', () => {
    expect(catalog.search('AIR squat').map((e) => e.id)).toContain('bw-air-squat');
    expect(catalog.search('military').map((e) => e.id)).toContain('bb-overhead-press');
    expect(catalog.search('   ').length).toBe(catalog.length);
    expect(catalog.search('zzzz-no-such-thing')).toEqual([]);
  });

  it('search forgives hyphens, spacing and plurals, best matches first', () => {
    for (const q of ['pushup', 'push-ups', 'Push ups', 'PUSH UP']) {
      expect(catalog.search(q)[0]?.id).toBe('bw-push-up');
    }
    // An alias that starts with the query beats a name that merely contains a word of it.
    expect(catalog.search('air squat')[0]?.id).toBe('bw-air-squat');
    expect(catalog.search('air squat').map((e) => e.id)).not.toContain('bw-chair-squat');
    expect(catalog.search('bench presses').map((e) => e.id)).toContain('bb-bench-press');
    expect(catalog.search('deadlifts').map((e) => e.id)).toContain('bb-deadlift');
  });

  it('search reads gym shorthand as the words the catalog uses', () => {
    const first = (q: string) => catalog.search(q)[0]?.id;
    expect(first('Incline DB Press')).toBe('db-incline-press');
    expect(first('Standing Barbell OHP')).toBe('bb-overhead-press');
    expect(first('Incline DB Flyes')).toBe('db-incline-fly');
    expect(first('KB swing')).toBe('kb-swing');
    // An apostrophe doesn't split a word, straight or curly.
    expect(first("Farmer's Carry")).toBe('db-farmer-carry');
    expect(first('Farmers carry')).toBe('db-farmer-carry');
    expect(first('World’s Greatest Stretch')).toBe('mob-worlds-greatest-stretch');
    expect(searchRank('db press', 'Dumbbell Bench Press')).toBe(2);
    expect(searchRank('ohp', 'Barbell Overhead Press')).toBe(2);
  });

  it('ranks matches: name prefix, alias prefix, name, alias', () => {
    expect(searchRank('push', 'Push Up')).toBe(0);
    expect(searchRank('air squat', 'Bodyweight Squat', ['Air Squat'])).toBe(1);
    expect(searchRank('squat', 'Goblet Squat')).toBe(2);
    expect(searchRank('press', 'Strict Thing', ['Shoulder Press'])).toBe(3);
    expect(searchRank('air', 'Chair Squat')).toBeNull();
    expect(searchRank('  ', 'Push Up')).toBeNull();
  });

  it('rejects duplicate ids', () => {
    const e = catalog.require('bw-push-up');
    expect(() => new ExerciseCatalog([e, e])).toThrow();
  });

  it('all returns a copy that cannot corrupt the catalog', () => {
    const all = catalog.all;
    all.length = 0;
    expect(catalog.all.length).toBe(469);
  });

  it('a custom catalog only knows its own exercises', () => {
    const subset: Exercise[] = catalog.byIds(['bw-push-up', 'bw-air-squat']);
    const custom = new ExerciseCatalog(subset, 7);
    expect(custom.length).toBe(2);
    expect(custom.version).toBe(7);
    expect(custom.byId('bw-burpee')).toBeUndefined();
  });
});

/**
 * Every exercise of a 12-week bodybuilding programme (push/pull/legs,
 * upper/lower, a body part a day and full body, with its warm-ups and
 * recovery days), under the name the programme gives it. Each is in the
 * catalog, and typing that name finds it.
 */
describe('a bodybuilding programme, by the names it uses', () => {
  const catalog = ExerciseCatalog.standard();
  const PROGRAMME: Readonly<Record<string, readonly string[]>> = {
    // Chest, shoulders and triceps.
    'bb-bench-press': ['Barbell Bench Press', 'Flat Barbell Bench Press'],
    'bb-incline-bench-press': ['Incline Bench Press'],
    'db-incline-press': ['Incline Dumbbell Press', 'Incline DB Press', 'Incline DB Bench Press'],
    'db-bench-press': ['Flat DB Press'],
    'bb-close-grip-bench-press': ['Close-Grip Bench Press'],
    'mc-chest-press': ['Machine Chest Press'],
    'plate-weighted-dip': ['Weighted Dips', 'Weighted Chest Dips', 'Weighted Straight Dips'],
    'bw-dip': ['Triceps Bar Dips'],
    'bw-deficit-push-up': ['Deficit Push-Ups'],
    'cb-chest-fly': ['Cable Chest Flyes (Mid)', 'Cable Flyes (Mid-Chest)'],
    'db-incline-fly': ['Incline DB Flyes'],
    'bb-overhead-press': ['Standing Barbell OHP', 'Overhead Barbell Press'],
    'bb-seated-overhead-press': ['Seated Barbell OHP'],
    'db-shoulder-press': ['Overhead Dumbbell Press'],
    'db-seated-shoulder-press': ['Seated DB Shoulder Press'],
    'db-arnold-press': ['Arnold Press (DB)'],
    'cb-lateral-raise': ['Cable Lateral Raises'],
    'db-lateral-raise': ['DB Lateral Raises'],
    'bb-skull-crusher': ['Skull Crushers (EZ Bar)', 'EZ Bar Skull Crushers'],
    'cb-triceps-pushdown': ['Cable Tricep Pushdowns', 'Rope Triceps Pushdowns'],
    'cb-single-arm-pushdown': ['Single-Arm Cable Pushdown'],
    'cb-overhead-triceps-extension': ['Overhead Cable Triceps Extension'],
    'db-overhead-triceps-extension': ['Overhead DB Triceps Extension'],
    // Back and biceps.
    'plate-weighted-pull-up': ['Weighted Pull-Ups'],
    'plate-weighted-chin-up': ['Weighted Chin-Ups'],
    'bb-bent-over-row': ['Barbell Bent-Over Row', 'Bent-Over Barbell Row'],
    'bb-pendlay-row': ['Pendlay Row', 'Barbell Pendlay Row'],
    'bb-t-bar-row': ['T-Bar Row'],
    'bb-rear-delt-row': ['Barbell Rear Delt Row'],
    'db-chest-supported-row': ['Chest-Supported DB Row'],
    'cb-seated-row': ['Seated Cable Row'],
    'cb-wide-grip-lat-pulldown': ['Lat Pulldown (Wide Grip)'],
    'cb-neutral-grip-lat-pulldown': ['Lat Pulldown (Neutral Grip)'],
    'cb-straight-arm-pulldown': ['Straight-Arm Pulldown', 'Cable Straight-Arm Pulldown'],
    'cb-face-pull': ['Face Pulls', 'Cable Face Pulls'],
    'db-rear-delt-fly': ['Rear Delt Flyes (DB)'],
    'cb-rear-delt-fly': ['Cable Rear Delt Flyes'],
    'bb-shrug': ['Trap Bar Shrugs', 'Smith Shrugs'],
    'bb-deadlift': ['Deadlifts (Conventional)', 'Conventional Deadlift'],
    'bb-rack-pull': ['Rack Pulls (Mid-Shin)'],
    'mc-back-extension': ['Hyperextensions'],
    'db-farmer-carry': ['Farmer’s Carry'],
    'bb-biceps-curl': ['Barbell Curl'],
    'bb-ez-bar-curl': ['EZ Bar Curl'],
    'db-hammer-curl': ['Hammer Curls (DB)', 'DB Hammer Curls'],
    'db-incline-curl': ['Incline DB Curl'],
    'db-concentration-curl': ['DB Concentration Curl'],
    'cb-bayesian-curl': ['Bayesian Cable Curl'],
    'bb-preacher-curl': ['Preacher Curl (EZ Bar)'],
    'cb-preacher-curl': ['Cable Preacher Curl'],
    'db-wrist-curl': ['Wrist Curls (Forearms)', 'Wrist Curls'],
    // Legs and core.
    'bb-back-squat': ['Barbell Back Squat'],
    'bb-front-squat': ['Front Squat', 'Barbell Front Squat'],
    'db-goblet-squat': ['Goblet Squat (DB)'],
    'mc-leg-press': ['Leg Press'],
    'mc-single-leg-press': ['Single-Leg Leg Press'],
    'bw-bulgarian-split-squat': ['Bulgarian Split Squat', 'Bulgarian Split Squats'],
    'db-walking-lunge': ['Walking Lunges (DB)'],
    'bb-rdl': ['Romanian Deadlift'],
    'bb-hip-thrust': ['Barbell Hip Thrust'],
    'mc-leg-extension': ['Leg Extensions'],
    'mc-leg-curl': ['Lying Hamstring Curls', 'Leg Curls'],
    'mc-seated-calf-raise': ['Seated Calf Raises'],
    'bw-calf-raise': ['Standing Calf Raises'],
    'bw-hanging-knee-raise': ['Hanging Knee to Chest'],
    'bw-hanging-leg-raise': ['Hanging Leg Raises'],
    'plate-weighted-plank': ['Plank with Weight', 'Weighted Plank'],
    'cb-wood-chop': ['Cable Woodchoppers'],
    // Warm-ups.
    'mob-band-dislocate': ['Shoulder Pass Through'],
    'band-pull-apart': ['Banded Pull Apart'],
    'bw-dive-bomber-push-up': ['Dive Bomber Push-ups'],
    'bw-inverted-row': ['Inverted Rows'],
    'mob-low-lunge-arch': ['Low Lunge Arch'],
    'mob-worlds-greatest-stretch': ['World’s Greatest Stretch'],
    'bw-plank-bird-dog': ['Bird Dog Plank Lifts'],
    'band-row': ['Banded Bent-over Row'],
    'bw-chin-up': ['Chin-ups'],
    'bw-pull-up': ['Pull-ups'],
    'mob-leg-swing': ['Leg Swings'],
    'bw-glute-bridge': ['Glute Bridge'],
    'bw-reverse-lunge-front-kick': ['Reverse Lunges to Front Kick'],
    'mob-deep-squat-rock': ['Deep Squat'],
    'bw-cossack-squat': ['Archer Squats'],
    'band-internal-rotation': ['Internal Shoulder Rotation'],
    'band-external-rotation': ['External Shoulder Rotation'],
    'bw-standing-iyt-raise': ['Standing Bodyweight IYT Raises'],
    'db-single-arm-press': ['Single-arm Overhead Press'],
    // Recovery days.
    'outdoor-cycling': ['Outdoor Cycling'],
    'mob-yoga-flow': ['Yoga'],
  };

  it('finds each exercise first under every name the programme uses', () => {
    for (const [id, names] of Object.entries(PROGRAMME)) {
      expect(catalog.byId(id), id).toBeDefined();
      for (const name of names) expect(catalog.search(name)[0]?.id, name).toBe(id);
    }
  });

  it('finds the ones several exercises answer to', () => {
    const found = (q: string) => catalog.search(q).map((e) => e.id);
    expect(found('Overhead Press')).toContain('bb-overhead-press');
    expect(found('Skull Crushers')).toEqual(['bb-skull-crusher', 'db-skull-crusher']);
    expect(found('Hamstrings Stretch')).toEqual(['str-lying-hamstring', 'str-standing-hamstring']);
    expect(found('Stationary Bike')).toContain('bike-steady');
    expect(found('Spin Bike')).toEqual(['bike-steady']);
  });

  it('logs the weighted ones with their weight', () => {
    for (const id of ['plate-weighted-dip', 'plate-weighted-pull-up', 'plate-weighted-chin-up']) {
      expect(catalog.require(id), id).toMatchObject({ measurement: 'loadedReps' });
      expect(takesLoad(catalog.require(id)), id).toBe(true);
    }
    // A hold is logged by its time.
    expect(catalog.require('plate-weighted-plank').measurement).toBe('duration');
  });
});
