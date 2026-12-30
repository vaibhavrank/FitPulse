import { WorkoutStore } from '../src/db/workouts';
import { routeDistance, thinRoute } from '../src/geo';
import type { RoutePoint } from '../src/types';
import { openTestDatabase } from '../test-support/sqlite';

const START = 1_800_000_000_000;
const workout = (event_id: string) => ({
  event_id,
  user_id: 'user',
  squad_id: 'squad',
  activity_type: 'RUN' as const,
  started_at: START,
});
const at = (seconds: number) => ({
  longitude: 77,
  latitude: 28 + seconds * 1e-5,
  timestamp: START + seconds * 1000,
});

test('a workout and its route survive the app being closed', () => {
  const db = openTestDatabase();
  const before = new WorkoutStore(db);
  before.start(workout('a'));
  before.addPoints([at(0), at(3)]);

  const after = new WorkoutStore(db);
  after.addPoints([at(6)]);

  expect(after.current()?.event_id).toBe('a');
  expect(after.points('a').map((point) => point[2])).toEqual([0, 3, 6]);
});

test('positions from before the start, repeated or out of order are skipped', () => {
  const store = new WorkoutStore(openTestDatabase());
  store.start(workout('a'));
  store.addPoints([at(-5), at(2), at(2), at(1), at(4)]);
  expect(store.points('a').map((point) => point[2])).toEqual([2, 4]);

  store.finish('a', 5, 0);
  store.addPoints([at(6)]);
  expect(store.points('a')).toHaveLength(2);
});

test('only one workout can be in progress', () => {
  const store = new WorkoutStore(openTestDatabase());
  store.start(workout('a'));
  expect(() => store.start(workout('b'))).toThrow();
});

test('distance ignores GPS jumps', () => {
  // 0.0001 degrees of latitude are 11.1 m.
  const route: RoutePoint[] = [
    [77, 28, 0],
    [77, 28.0001, 4],
    [77, 28.5, 5],
    [77, 28.0002, 8],
  ];
  expect(routeDistance(route, 'RUN')).toBeCloseTo(22.2, 1);
});

test('long routes are thinned evenly and keep both ends', () => {
  const route = Array.from({ length: 50_000 }, (_, i): RoutePoint => [77, 28, i]);
  const thinned = thinRoute(route, 20_000);
  expect(thinned).toHaveLength(20_000);
  expect(thinned[0]).toBe(route[0]);
  expect(thinned.at(-1)).toBe(route.at(-1));
  expect(new Set(thinned).size).toBe(20_000);
});

test('floors are added and taken away, but never below zero', () => {
  const store = new WorkoutStore(openTestDatabase());
  store.start({ ...workout('a'), activity_type: 'STAIRS' });
  store.addFloors('a', 3);
  store.addFloors('a', -1);
  expect(store.current()?.floors_climbed).toBe(2);
  store.addFloors('a', -5);
  expect(store.current()?.floors_climbed).toBe(0);
});

test('a database from before stair climbs keeps its workouts', () => {
  const db = openTestDatabase();
  new WorkoutStore(db).start(workout('a'));
  db.execSync('ALTER TABLE workouts DROP COLUMN floors_climbed');

  const updated = new WorkoutStore(db);
  updated.addFloors('a', 1);
  expect(updated.current()).toMatchObject({ event_id: 'a', floors_climbed: 1 });
});

test('a new install gets back earlier workouts without touching the ones on the phone', () => {
  const store = new WorkoutStore(openTestDatabase());
  store.start(workout('waiting'));
  store.finish('waiting', 60, 0);
  const record = (event_id: string) => ({
    event_id,
    squad_id: 'squad',
    activity_type: 'STAIRS' as const,
    distance_meters: 0,
    duration_seconds: 90,
    xp_earned: 30,
    occurred_at: new Date(START - 1000).toISOString(),
    floors_climbed: 6,
  });
  const fromServer = [record('waiting'), record('old')];
  store.restore('user', fromServer);
  store.restore('user', fromServer);

  const [waiting, old, ...others] = store.history('user');
  expect(others).toEqual([]);
  expect(waiting).toMatchObject({ event_id: 'waiting', status: 'pending', activity_type: 'RUN' });
  expect(old).toMatchObject({
    event_id: 'old',
    status: 'synced',
    started_at: START - 91_000,
    duration_seconds: 90,
    xp_earned: 30,
    floors_climbed: 6,
  });
  expect(store.history('other')).toEqual([]);
});

test('a database from before heights keeps its parts', () => {
  const db = openTestDatabase();
  const part = { kind: 'walk' as const, from: 0, to: 60, metres: 70, up: 4, down: 1 };
  new WorkoutStore(db).saveParts('a', [part]);
  for (const column of ['parts DROP COLUMN up', 'parts DROP COLUMN down', 'motion DROP COLUMN height']) {
    db.execSync(`ALTER TABLE ${column}`);
  }
  expect(new WorkoutStore(db).parts('a')).toEqual([{ ...part, up: 0, down: 0 }]);
});

test('a new install gets back what was done in a workout', () => {
  const store = new WorkoutStore(openTestDatabase());
  store.restore('user', [
    {
      event_id: 'mixed',
      squad_id: 'squad',
      activity_type: 'WALK',
      distance_meters: 70,
      duration_seconds: 90,
      xp_earned: 17,
      occurred_at: new Date(START).toISOString(),
      floors_climbed: null,
      parts: [
        { kind: 'walk', start: 0, end: 60, distance_meters: 70, climbed_meters: 0, descended_meters: 0 },
        { kind: 'stairs', start: 60, end: 90, distance_meters: 0, climbed_meters: 6.4, descended_meters: 0 },
      ],
    },
  ]);
  expect(store.history('user')[0].activity_type).toBe('MIXED');
  expect(store.parts('mixed')).toEqual([
    { kind: 'walk', from: 0, to: 60, metres: 70, up: 0, down: 0 },
    { kind: 'stairs', from: 60, to: 90, metres: 0, up: 6.4, down: 0 },
  ]);
});

test('a pause stops the clock and survives the app being closed', () => {
  const db = openTestDatabase();
  const before = new WorkoutStore(db);
  before.start(workout('a'));
  const current = before.current()!;
  before.addPoints([at(0), at(10)]);
  before.pause('a', START + 12_000);
  before.pause('a', START + 15_000);

  const store = new WorkoutStore(db);
  expect(store.isPaused('a')).toBe(true);
  store.addPoints([at(20)]);
  expect(store.elapsed(current, START + 60_000)).toBe(12);

  store.resume('a', START + 112_000);
  expect(store.isPaused('a')).toBe(false);
  // One point from the moment of resuming, one late from the pause, and one new.
  store.addPoints([at(112), at(50), at(115)]);
  expect(store.points('a').map((point) => point[2])).toEqual([0, 10, 15]);
  expect(store.elapsed(current, START + 120_000)).toBe(20);
  expect(store.pauses(current)).toEqual([12]);

  store.discard('a');
  expect(store.pauses(current)).toEqual([]);
});

test('the way covered during a pause adds no distance', () => {
  const route: RoutePoint[] = [
    [77, 28, 0],
    [77, 28.0001, 4],
    [77, 28.0003, 10],
    [77, 28.0004, 14],
  ];
  expect(routeDistance(route, 'RUN')).toBeCloseTo(44.5, 1);
  expect(routeDistance(route, 'RUN', [4])).toBeCloseTo(22.2, 1);
  expect(routeDistance([], 'RUN', [4])).toBe(0);
});
