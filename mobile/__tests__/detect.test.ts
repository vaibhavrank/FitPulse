import type { SensorReading } from '../modules/height-sensor';
import { WorkoutStore } from '../src/db/workouts';
import { climbsIn, type Part, toParts, withoutSlopes } from '../src/detect/parts';
import { measureDistance, measureHeights } from '../src/detect/measure';
import { SpeedMeter } from '../src/detect/speed';
import { StepMeter } from '../src/detect/steps';
import type { Climb } from '../src/height/climbs';
import { PATH_SCRIPT } from '../src/map/path';
import { WorkoutSensor } from '../src/recording/workoutSensor';
import type { ActivityType } from '../src/types';
import { START } from '../test-support/phone';
import { openTestDatabase } from '../test-support/sqlite';
import { Walker } from '../test-support/walker';

/** The app without any screen: a workout in progress, its sensors and its database. */
function startWorkout(type: ActivityType = 'WALK', hasPressure = true) {
  const store = new WorkoutStore(openTestDatabase());
  let listener: ((reading: SensorReading) => void) | null = null;
  const phone = {
    isAvailable: () => hasPressure,
    addListener: (_: 'reading', next: (reading: SensorReading) => void) => {
      if (listener) throw new Error('Two listeners');
      listener = next;
      return { remove: () => void (listener = null) };
    },
  };
  let sensor = new WorkoutSensor(store, phone);
  const walker = new Walker(
    (reading) => listener?.(reading),
    (positions) => {
      jest.setSystemTime(walker.time);
      store.addPoints(positions);
      sensor.addPositions(positions);
    },
    hasPressure,
  );
  store.start({
    event_id: 'a', user_id: 'user', squad_id: 'squad', activity_type: type, started_at: START,
  });
  sensor.update();
  return {
    store,
    walker,
    get sensor() { return sensor; },
    isListening: () => listener !== null,
    /** As after Android closed the app: only the database is left. */
    restart() {
      listener = null;
      sensor = new WorkoutSensor(store, phone);
      sensor.update();
    },
    kinds: () => sensor.parts('a').map(({ kind }) => kind),
  };
}

beforeEach(() => void jest.useFakeTimers({ now: START }));
afterEach(() => void jest.useRealTimers());

test('finds each activity of one workout, with stairs and a lift between them', () => {
  const { walker, sensor, kinds } = startWorkout();
  walker.go('walk', 120).go('upstairs', 40).go('walk', 60).go('lift', 10).go('walk', 60)
    .go('run', 120).go('walk', 30).go('cycle', 180);
  expect(kinds()).toEqual(['walk', 'stairs', 'walk', 'lift', 'walk', 'run', 'walk', 'cycle']);
  const changes = [120, 160, 220, 230, 290, 410, 440];
  sensor.parts('a').slice(1).forEach(({ from }, i) => {
    expect(Math.abs(from - changes[i])).toBeLessThanOrEqual(7);
  });
});

test('notices a change within 10 seconds', () => {
  for (const [from, to, kind] of [
    ['walk', 'run', 'run'], ['run', 'walk', 'walk'], ['walk', 'cycle', 'cycle'],
    ['walk', 'cycleMounted', 'cycle'], ['walk', 'car', 'vehicle'],
  ] as const) {
    const { walker, kinds } = startWorkout();
    walker.go(from, 60).go(to, 10);
    expect([to, kinds().at(-1)]).toEqual([to, kind]);
  }
});

test('knows a run without GPS, and on a phone without a pressure sensor', () => {
  const { walker, kinds } = startWorkout('RUN', false);
  walker.go('runIndoors', 60).go('walk', 60);
  expect(kinds()).toEqual(['run', 'walk']);
});

test('a red light does not split a ride, but a long rest is a part of its own', () => {
  const { walker, kinds } = startWorkout();
  walker.go('cycle', 120).go('still', 45).go('cycle', 120);
  expect(kinds()).toEqual(['cycle']);
  walker.go('still', 200).go('cycle', 60);
  expect(kinds()).toEqual(['cycle', 'still', 'cycle']);
});

test('a car in traffic stays a car', () => {
  const { walker, kinds } = startWorkout();
  walker.go('walk', 60).go('car', 120).go('still', 60).go('car', 60).go('walk', 60);
  expect(kinds()).toEqual(['walk', 'vehicle', 'walk']);
});

test('pausing stops the sensors, and the parts go on afterwards', () => {
  const workout = startWorkout();
  const { store, walker, sensor, kinds } = workout;
  walker.go('walk', 60);
  store.pause('a', walker.time);
  sensor.update();
  expect(workout.isListening()).toBe(false);
  walker.go('car', 300);
  store.resume('a', walker.time);
  sensor.update();
  sensor.update();
  walker.go('walk', 60);
  expect(kinds()).toEqual(['walk']);
  expect(sensor.parts('a')[0].to).toBeCloseTo(120, 0);
});

test('goes on after Android closed the app', () => {
  const workout = startWorkout();
  workout.walker.go('walk', 60).go('run', 60);
  workout.restart();
  workout.walker.go('run', 30).go('upstairs', 30).go('walk', 30);
  expect(workout.kinds()).toEqual(['walk', 'run', 'stairs', 'walk']);
});

test('counts floors only in a stair climb, and stops when the workout ends', () => {
  const stairs = startWorkout('STAIRS');
  stairs.walker.go('still', 10).go('upstairs', 40);
  expect(stairs.store.current()?.floors_climbed).toBe(4);
  const walk = startWorkout('WALK');
  walk.walker.go('walk', 10).go('upstairs', 40);
  expect(walk.store.current()?.floors_climbed).toBeNull();
  walk.store.finish('a', 50, 0);
  walk.sensor.update();
  expect(walk.isListening()).toBe(false);
});

test('parts stay when the workout is sent, and movement goes after some time', () => {
  const { store } = startWorkout();
  store.addMoment('a', { cadence: 111.6, shake: 3.14159, speed: null, height: 2.004 }, START + 5000);
  expect(store.moments('a')).toEqual([{ seconds: 5, cadence: 112, shake: 3.14, speed: null, height: 2 }]);
  store.finish('a', 60, 70);
  const parts = [{ kind: 'walk' as const, from: 5, to: 60, metres: 70, up: 6, down: 2 }];
  store.saveParts('a', parts);
  store.markSynced('a', 70, 7);
  expect(store.parts('a')).toEqual(parts);
  for (let i = 1; i <= 20; i++) {
    const id = `later-${i}`;
    store.start({ event_id: id, user_id: 'user', squad_id: 'squad', activity_type: 'RUN', started_at: START + i });
    store.finish(id, 60, 0);
  }
  store.saveParts('later-20', []);
  expect(store.hasMotion('a')).toBe(false);
  expect(store.parts('a')).toEqual(parts);
});

test('a bridge crossed by bike is neither stairs nor a lift', () => {
  const climb: Climb = { kind: 'lift', points: [[10, 0], [20, 5]] };
  const moments = (kind: 'cycle' | 'walk') =>
    Array.from({ length: 40 }, (_, seconds) => ({ seconds, kind }));
  expect(withoutSlopes([climb], moments('cycle'))).toEqual([]);
  expect(withoutSlopes([climb], moments('walk'))).toEqual([climb]);
  expect(climbsIn([climb], toParts(moments('walk'), []))).toEqual([]);
  expect(climbsIn([climb], toParts(moments('walk'), [climb]))).toEqual([climb]);
  expect(climbsIn([climb], [])).toEqual([climb]);
});

test('measures a part without GPS jumps, pauses and other parts', () => {
  const at = (seconds: number, metres: number): [number, number, number] =>
    [77, 28 + metres / 111_195, seconds];
  const route = [at(0, 0), at(10, 14), at(13, 500), at(20, 28), at(30, 42), at(40, 90)];
  const walk = { kind: 'walk' as const, from: 0, to: 30 };
  const metres = (part: Part, pauses: number[] = []) =>
    measureDistance([part], route, pauses).metres[0];
  expect(metres(walk)).toBeCloseTo(42, 0);
  expect(metres(walk, [20])).toBeCloseTo(28, 0);
  expect(metres({ ...walk, kind: 'stairs' })).toBe(0);
});

test('a ride counts at its own speed, and a vehicle does not count for the whole', () => {
  const at = (seconds: number, metres: number): [number, number, number] =>
    [77, 28 + metres / 111_195, seconds];
  const route = [at(0, 0), at(10, 14), at(20, 94), at(30, 294)];
  const { metres, along, total } = measureDistance(
    [
      { kind: 'walk', from: 0, to: 10 },
      { kind: 'cycle', from: 10, to: 20 },
      { kind: 'vehicle', from: 20, to: 30 },
    ],
    route,
    [],
  );
  expect(metres.map(Math.round)).toEqual([14, 80, 200]);
  expect(along.map(Math.round)).toEqual([0, 14, 94, 94]);
  expect(Math.round(total)).toBe(94);
});

test('hills count in a walk, but not noise or a change during a pause', () => {
  const moments = [0, 0.8, 0.1, 3, 6, 5.5, 2, 9].map((height, i) => ({
    seconds: i * 10, cadence: 110, shake: 3, speed: 1.4, height,
  }));
  const walk = { kind: 'walk' as const, from: 0, to: 70 };
  expect(measureHeights(walk, moments, [], [65])).toEqual({ up: 6, down: 4 });
  const climbs: Climb[] = [{ kind: 'stairs', points: [[20, 0], [60, 6.4]] }];
  expect(measureHeights({ kind: 'stairs', from: 20, to: 60 }, moments, climbs, []))
    .toEqual({ up: 6.4, down: 0 });
});

test('the rhythm of steps does not depend on how often the phone measures', () => {
  for (const spacing of [20, 40, 62]) {
    const meter = new StepMeter();
    for (let time = 0; time < 8000; time += spacing) {
      const phase = (time / 60_000) * 110 * 2 * Math.PI;
      meter.add([[time, 9.8 + 4 * Math.sin(phase) + 3 * Math.sin(phase / 2)]]);
    }
    expect(Math.abs(meter.read()!.cadence! - 110)).toBeLessThan(4);
  }
  expect(new StepMeter().read()).toBeNull();
});

test('speed comes from GPS, or from place to place, and is unknown without a signal', () => {
  const at = (timestamp: number, metres: number, speed: number | null) =>
    ({ longitude: 77, latitude: 28 + metres / 111_195, timestamp, speed });
  const measured = new SpeedMeter();
  measured.add([at(0, 0, 1.4), at(3000, 60, 1.3), at(6000, 8, 1.4)], 6000);
  expect(measured.read(6000)).toBe(1.4);
  expect(measured.read(20_000)).toBeNull();
  const plain = new SpeedMeter();
  plain.add([at(0, 0, 0), at(3000, 6, 0), at(6000, 12, 0)], 6000);
  expect(plain.read(6000)).toBeCloseTo(2, 1);
});

test('the route is cut into colours where the activity changes', () => {
  const { inColors, measure } = new Function(`${PATH_SCRIPT}; return { inColors, measure };`)();
  const path = [0, 10, 20, 30].map((seconds) => [77, 28 + seconds / 1e5, seconds]);
  const along = measure(path);
  const parts = [{ from: 0, to: 10, color: 'a' }, { from: 10, to: 25, color: 'b' }];
  const cuts = inColors(path, along, parts, 0, along[3]);
  expect(cuts.map(({ color }: { color?: string }) => color)).toEqual(['a', 'b', undefined]);
  expect(cuts[0].to).toBeCloseTo(along[1]);
  expect(cuts[2].to).toBe(along[3]);
  expect(inColors(path, along, [], 0, 10)).toEqual([{ from: 0, to: 10 }]);
});

