import { ApiError } from '../src/api/client';
import type { SyncItem, SyncResult } from '../src/api/fitpulse';
import { WorkoutStore } from '../src/db/workouts';
import { SyncQueue } from '../src/sync/syncQueue';
import { openTestDatabase } from '../test-support/sqlite';

const START = 1_800_000_000_000;

const accept = (items: SyncItem[]): SyncResult[] =>
  items.map(({ event_id }) => ({
    event_id,
    status: 'accepted',
    distance_meters: 100,
    xp_earned: 10,
    detail: null,
  }));

function setUp() {
  const store = new WorkoutStore(openTestDatabase());
  const sync = jest.fn(async (items: SyncItem[]) => accept(items));
  const queue = new SyncQueue(store, { sync }, () => 'user');
  const add = (event_id: string, { user_id = 'user', points = 2 } = {}) => {
    store.start({ event_id, user_id, squad_id: 'squad', activity_type: 'RUN', started_at: START });
    store.addPoints(
      Array.from({ length: points }, (_, i) => ({
        longitude: 77,
        latitude: 28,
        timestamp: START + i * 1000,
      })),
    );
    store.finish(event_id, 60, 0);
  };
  const statuses = () => store.history('user').map((workout) => workout.status);
  return { store, sync, queue, add, statuses };
}

test('a workout is sent again with the same ID when the answer was lost', async () => {
  const { store, sync, queue, add, statuses } = setUp();
  add('a');
  sync.mockRejectedValueOnce(new ApiError('Cannot reach FitPulse.', 0));

  expect(await queue.flush()).toBe('offline');
  expect(statuses()).toEqual(['pending']);

  expect(await queue.flush()).toBe('done');
  expect(sync.mock.calls[1]).toEqual(sync.mock.calls[0]);
  expect(store.history('user')[0]).toMatchObject({ status: 'synced', xp_earned: 10 });
  expect(store.points('a')).toEqual([]);

  await queue.flush();
  expect(sync).toHaveBeenCalledTimes(2);
});

test('the route and the end time are sent; a workout without GPS has no distance', async () => {
  const { sync, queue, add } = setUp();
  add('gps');
  add('no-signal', { points: 1 });
  await queue.flush();

  const [withRoute, without] = sync.mock.calls[0][0];
  expect(withRoute).toEqual({
    event_id: 'gps',
    squad_id: 'squad',
    activity_type: 'RUN',
    duration_seconds: 60,
    occurred_at: new Date(START + 60_000).toISOString(),
    route: [
      [77, 28, 0],
      [77, 28, 1],
    ],
  });
  expect(without).toMatchObject({ distance_meters: 0 });
  expect(without).not.toHaveProperty('route');
});

test('at most 50 workouts are sent at once', async () => {
  const { sync, queue, add } = setUp();
  for (let i = 0; i < 120; i++) add(`w${i}`);
  await queue.flush();
  expect(sync.mock.calls.map(([items]) => items.length)).toEqual([50, 50, 20]);
});

test('large routes are split into smaller batches', async () => {
  const { sync, queue, add } = setUp();
  for (let i = 0; i < 3; i++) add(`w${i}`, { points: 15_000 });
  await queue.flush();
  expect(sync.mock.calls.map(([items]) => items.length)).toEqual([2, 1]);
});

test('a refused workout does not block the others and can be retried', async () => {
  const { store, sync, queue, add, statuses } = setUp();
  add('a');
  add('b');
  sync.mockImplementationOnce(async (items) => {
    const results = accept(items);
    results[0] = { ...results[0], status: 'rejected', detail: 'Not a member' };
    return results;
  });
  await queue.flush();
  expect(statuses().sort()).toEqual(['rejected', 'synced']);
  expect(store.points('a')).toHaveLength(2);

  store.retry('a');
  await queue.flush();
  expect(statuses()).toEqual(['synced', 'synced']);
});

test('a workout finished during a flush is sent by it', async () => {
  const { sync, queue, add, statuses } = setUp();
  add('a');
  const first = queue.flush();
  add('b');
  await Promise.all([first, queue.flush()]);
  expect(statuses()).toEqual(['synced', 'synced']);
  expect(sync).toHaveBeenCalledTimes(2);
});

test("another user's workouts stay on the phone", async () => {
  const { store, sync, queue, add } = setUp();
  add('theirs', { user_id: 'other' });
  await queue.flush();
  expect(sync).not.toHaveBeenCalled();
  expect(store.pending('other', 1)).toHaveLength(1);
});

test('a stair climb is sent with its floors', async () => {
  const { store, sync, queue } = setUp();
  store.start({
    event_id: 'climb',
    user_id: 'user',
    squad_id: 'squad',
    activity_type: 'STAIRS',
    started_at: START,
  });
  store.addFloors('climb', 6);
  store.finish('climb', 156, 0);
  await queue.flush();

  const [climb] = sync.mock.calls[0][0];
  expect(climb).toMatchObject({ distance_meters: 0, floors_climbed: 6 });
  expect(climb).not.toHaveProperty('route');
});

test('pauses are sent with the route, and only when there were any', async () => {
  const { store, sync, queue, add } = setUp();
  add('without');
  store.start({
    event_id: 'with', user_id: 'user', squad_id: 'squad', activity_type: 'RUN', started_at: START,
  });
  const point = (seconds: number) => ({
    longitude: 77, latitude: 28, timestamp: START + seconds * 1000,
  });
  store.addPoints([point(0)]);
  store.pause('with', START + 1000);
  store.resume('with', START + 101_000);
  store.addPoints([point(105)]);
  store.finish('with', 5, 0);
  await queue.flush();

  const [without, withPause] = sync.mock.calls[0][0];
  expect(without).not.toHaveProperty('pauses');
  expect(withPause).toMatchObject({ route: [[77, 28, 0], [77, 28, 5]], pauses: [1] });
});

describe('a workout with several activities', () => {
  const mixed = () => {
    const all = setUp();
    all.store.start({
      event_id: 'mixed', user_id: 'user', squad_id: 'squad', activity_type: 'MIXED', started_at: START,
    });
    all.store.saveParts('mixed', [
      { kind: 'walk', from: 0, to: 30, metres: 40, up: 3.14, down: 0 },
      { kind: 'run', from: 30, to: 60, metres: 90, up: 0, down: 0 },
    ]);
    all.store.finish('mixed', 60, 130);
    return all;
  };

  test('is sent with its parts, and the server decides on type and distance', async () => {
    const { sync, queue } = mixed();
    await queue.flush();
    const [item] = sync.mock.calls[0][0];
    expect(item.parts).toEqual([
      { kind: 'walk', start: 0, end: 30, climbed_meters: 3.1, descended_meters: 0 },
      { kind: 'run', start: 30, end: 60, climbed_meters: 0, descended_meters: 0 },
    ]);
    expect(item.climbs).toEqual([]);
    expect(item).not.toHaveProperty('activity_type');
    expect(item).not.toHaveProperty('distance_meters');
  });

  test('waits while the server is too old for parts', async () => {
    const { sync, queue, statuses } = mixed();
    sync.mockImplementationOnce(async (items) =>
      accept(items).map((result) => ({
        ...result, status: 'rejected', detail: 'activity_type: Field required',
      })),
    );
    expect(await queue.flush()).toBe('error');
    expect(statuses()).toEqual(['pending']);
    expect(await queue.flush()).toBe('done');
    expect(statuses()).toEqual(['synced']);
  });
});
