import type { HeightReading } from '../modules/height-sensor';
import { WorkoutStore } from '../src/db/workouts';
import { type Climb, floorLabel, levelAt, levels, totals, withoutHills } from '../src/height/climbs';
import { ClimbTracker } from '../src/height/climbTracker';
import type { RoutePoint } from '../src/types';
import { openTestDatabase } from '../test-support/sqlite';
import { Phone, START } from '../test-support/phone';

/** Records a phone's readings as the app does, and returns the climbs it saved. */
function record(move: (phone: Phone) => void) {
  const store = new WorkoutStore(openTestDatabase());
  store.start({
    event_id: 'a', user_id: 'user', squad_id: 'squad', activity_type: 'WALK', started_at: START,
  });
  const tracker = new ClimbTracker();
  move(
    new Phone((reading: HeightReading) => {
      const update = tracker.add(reading);
      if (update) store.addClimb('a', update);
    }),
  );
  return { store, climbs: store.climbs('a') };
}
/** Points to the north, each as [seconds, metres]. */
const north = (...points: [number, number][]) =>
  points.map(([seconds, metres]): RoutePoint => [77, 28 + metres / 111_195, seconds]);
const rise = ({ points }: Climb) => points[points.length - 1][1];

test('tells stairs from a lift, up and down', () => {
  const { climbs } = record((phone) =>
    phone.rest(20).climb(15, 0.3).walk(20).ride(0, 1).walk(20).ride(30, 1.5).walk(15).climb(24, 0.4).rest(10),
  );
  expect(climbs.map(({ kind }) => kind)).toEqual(['stairs', 'lift', 'lift', 'stairs']);
  [15, -15, 30, -6].forEach((metres, i) => {
    expect(Math.abs(rise(climbs[i]) - metres)).toBeLessThan(0.8);
  });
  expect(levels(climbs).at(-1)?.[1]).toBeCloseTo(24, -1);
});

test('a slow lift is known by the missing steps', () => {
  const { climbs } = record((phone) => phone.walk(20).ride(12, 0.5).walk(20));
  expect(climbs.map(({ kind }) => kind)).toEqual(['lift']);
});

test('stairs right after a lift become their own climb', () => {
  const { climbs } = record((phone) => phone.walk(10).ride(30, 1).climb(45, 0.3).rest(10));
  expect(climbs.map(({ kind }) => kind)).toEqual(['lift', 'stairs']);
  expect(levels(climbs).at(-1)?.[1]).toBeGreaterThan(43);
});

test('landings do not break up the stairs', () => {
  const { climbs } = record((phone) => {
    phone.rest(5);
    for (let floor = 1; floor <= 6; floor++) phone.climb(floor * 3, 0.35).walk(3);
    phone.rest(10);
  });
  expect(climbs).toHaveLength(1);
  expect(climbs[0].kind).toBe('stairs');
});

test('weather, walking on the flat and a door are no climbs', () => {
  const { climbs } = record((phone) =>
    phone.rest(600, 1.5).walk(600).jump(0.8).walk(5).jump(-0.8).walk(60),
  );
  expect(climbs).toEqual([]);
});

test('climbs stay when the workout is sent, and go when it is discarded', () => {
  const { store } = record((phone) => phone.rest(5).climb(9, 0.3).rest(10));
  store.finish('a', 60, 100);
  store.markSynced('a', 100, 10);
  expect(store.climbs('a')).toHaveLength(1);
  store.discard('a');
  expect(store.climbs('a')).toEqual([]);
});

test('a hill is not stairs', () => {
  const climb: Climb = { kind: 'stairs', points: [[10, 0], [40, 5]] };
  expect(withoutHills([climb], north([0, 0], [40, 100]))).toEqual([]);
  expect(withoutHills([climb], north([0, 0], [40, 11]))).toEqual([climb]);
  expect(withoutHills([climb], [])).toEqual([climb]);
});

test('stairs stay although GPS strays indoors', () => {
  const climb: Climb = { kind: 'stairs', points: [[20, 0], [30, 3]] };
  // Walked north at 1.4 m/s, then GPS jumps back or aside by up to 30 m.
  expect(withoutHills([climb], north([0, 0], [10, 14], [20, 28], [30, 0]))).toEqual([climb]);
  const aside: RoutePoint[] = [...north([0, 0], [10, 14], [20, 28]), [77.0003, 28.00025, 30]];
  expect(withoutHills([climb], aside)).toEqual([climb]);
});

test('a short slope at an even pace is a hill, on foot and on a bike', () => {
  const slope: Climb = { kind: 'stairs', points: [[20, 0], [32, 2.2]] };
  expect(withoutHills([slope], north([0, 0], [10, 14], [20, 28], [30, 42]))).toEqual([]);
  const ride: Climb = { kind: 'lift', points: [[20, 0], [22, -2]] };
  // The next point is not there yet, but nobody rides into a lift at 6 m/s.
  expect(withoutHills([ride], north([10, 0], [20, 60]))).toEqual([]);
});

test('stairs after getting off a bike are shown', () => {
  const climb: Climb = { kind: 'stairs', points: [[20, 0], [40, 6]] };
  expect(withoutHills([climb], north([0, 0], [10, 60], [20, 100], [30, 105], [40, 108]))).toEqual([climb]);
});

test('heights, floors and totals', () => {
  const climbs: Climb[] = [
    { kind: 'stairs', points: [[0, 0], [10, 3], [20, 6.2], [30, 6], [40, 3]] },
    { kind: 'lift', points: [[60, 0], [70, -9]] },
  ];
  const known = levels(climbs);
  expect(levelAt(known, 5)).toBe(1.5);
  expect(levelAt(known, 50)).toBe(3);
  expect(levelAt(known, 65)).toBe(-1.5);
  expect(levelAt(known, 99)).toBe(-6);
  expect(levelAt([], 5)).toBe(0);
  expect([floorLabel(6), floorLabel(-6), floorLabel(-0.4)]).toEqual(['+2', '−2', '0']);
  const { up, down, lift } = totals(climbs);
  expect(up).toBeCloseTo(6.2);
  expect(down).toBeCloseTo(3.2);
  expect(lift).toBeCloseTo(9);
});
