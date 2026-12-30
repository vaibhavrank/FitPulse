import type { Climb } from '../src/height/climbs';
import { climbReplay } from '../src/height/replayClock';
import { toScene } from '../src/height/scene';
import { PATH_SCRIPT } from '../src/map/path';
import { TOWER_SCRIPT } from '../src/map/towers';
import type { RoutePoint } from '../src/types';

const page = new Function('feature', `${PATH_SCRIPT}; ${TOWER_SCRIPT};
  return { apart, beside, groundBehind, levelAt, replayClock, replayTime, shaft, spotOn, stairs, timeAt };`)(
  (type: string, coordinates: unknown, properties: unknown) => ({ type, coordinates, properties }),
);

/** A point every 10 s, 11 m apart, then standing still with GPS straying. */
const ROUTE: RoutePoint[] = [
  [77, 28, 0], [77, 28.0001, 10], [77, 28.0002, 20], [77.0001, 28.0002, 30], [77, 28.0003, 40], [77, 28.0004, 60],
];
const DOWN: Climb = { kind: 'lift', points: [[22, 0], [30, -6], [38, -12]] };

test('during a climb the route stays at one place, and time goes on', () => {
  const { path, climbs, start } = toScene(ROUTE, [], [DOWN]);
  expect(path.map((point) => point[2])).toEqual([0, 10, 20, 22, 30, 38, 40, 60]);
  expect(path[4].slice(0, 2)).toEqual(climbs[0].place);
  expect(climbs[0].place).toEqual([77, 28.0002]);
  // Began 12 m above the lowest place.
  expect(start).toBe(12);
  expect(climbs[0].levels).toEqual([[22, 12], [30, 6], [38, 0]]);
});

test('a second climb nearby is in the same tower, and one further away is not', () => {
  const again: Climb = { kind: 'stairs', points: [[42, 0], [50, 3]] };
  expect(new Set(toScene(ROUTE, [], [DOWN, again]).climbs.map(({ place }) => String(place))).size).toBe(1);
  const far: RoutePoint[] = [...ROUTE.slice(0, 5), [77, 28.01, 41], [77, 28.01, 49], [77, 28.01, 60]];
  expect(new Set(toScene(far, [], [DOWN, again]).climbs.map(({ place }) => String(place))).size).toBe(2);
});

test('pauses are still marked, and without a route there is no scene', () => {
  expect(toScene(ROUTE, [15], []).path[2]).toEqual([77, 28.0002, 20, 1]);
  expect(toScene([], [], [DOWN])).toEqual({ path: [], climbs: [], start: 0 });
});

test('indoors without GPS, stairs stand where the user was last seen', () => {
  const { path, climbs } = toScene([], [], [DOWN], [77.5, 12.9]);
  expect(climbs[0].place).toEqual([77.5, 12.9]);
  expect(path.at(-1)).toEqual([77.5, 12.9, 38]);
  // Until there is a climb, the map does not claim to know the place.
  expect(toScene([], [], [], [77.5, 12.9]).path).toEqual([]);
});

test('a replay gives a short lift enough time', () => {
  const path = Array.from({ length: 301 }, (_, i) => [77, 28 + i / 1e4, i * 3]);
  const clock = page.replayClock(path, [[300, 312]]);
  const watched = (clock[104] - clock[100]) / clock.at(-1);
  expect(watched).toBeGreaterThan(0.1);
  expect(page.replayTime(path, clock, 1)).toBe(900);
});

test('stairs turn at each half floor and carry the user to the next', () => {
  expect(page.spotOn('stairs', 0)[0]).toBe(page.spotOn('stairs', 3)[0]);
  expect(page.spotOn('stairs', 1.49)[0]).toBeCloseTo(page.spotOn('stairs', 1.51)[0], 0);
  const steps = page.stairs([77, 28], 0, [0, 6], 3);
  expect(steps).toHaveLength(24);
  expect(steps.at(-1).properties.top).toBe(6);
  // However high the climb, only the floors near the user are drawn.
  expect(page.stairs([77, 28], 0, [0, 300], 150).length).toBeLessThan(200);
});

test('places beside a tower turn with it', () => {
  const east = page.beside([77, 28], 90, 0, 10);
  expect(page.apart([77, 28], east)).toBeCloseTo(10);
  expect(east[0]).toBeGreaterThan(77);
});

test('something in the air covers the ground behind it', () => {
  // Halfway between the ground and the camera, it covers ground twice as far away.
  expect(page.groundBehind([1, 0], 50, [0, 0], 100)).toEqual([2, 0]);
  expect(page.groundBehind([1, 0], 0, [0, 0], 100)).toEqual([1, 0]);
});

test('a stair replay cuts rests short', () => {
  const climbs: Climb[] = [
    { kind: 'stairs', points: [[10, 0], [40, 9]] },
    { kind: 'stairs', points: [[340, 0], [370, 9]] },
  ];
  const { length, timeAt } = climbReplay(climbs);
  expect(length).toBeCloseTo(65 / 6);
  expect([timeAt(0), timeAt(1)]).toEqual([10, 370]);
  expect(timeAt(30 / 65)).toBeCloseTo(40);
  expect(climbReplay([]).timeAt(0)).toBe(0);
});
