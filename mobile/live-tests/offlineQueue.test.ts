/**
 * Runs the app's own API client, storage and queue against a running Compose stack:
 * `docker compose up -d --wait ingestion-fastapi scoring-springboot`.
 */
import { randomUUID } from 'node:crypto';

import { ApiClient, type Tokens } from '../src/api/client';
import { FitPulseApi, type Leaderboard } from '../src/api/fitpulse';
import { WorkoutStore } from '../src/db/workouts';
import { periodOfDays } from '../src/challenges';
import { routeDistance } from '../src/geo';
import { SyncQueue } from '../src/sync/syncQueue';
import { openTestDatabase } from '../test-support/sqlite';

const API_URL = process.env.API_URL ?? 'http://localhost:8000';
const SCORING_URL = process.env.SCORING_URL ?? 'http://localhost:8080';

const realFetch = globalThis.fetch;
let network: 'online' | 'offline' | 'answers are lost' = 'online';
globalThis.fetch = async (...request) => {
  if (network === 'offline') throw new TypeError('Network request failed');
  const response = await realFetch(...request);
  if (network === 'answers are lost') throw new TypeError('Network request failed');
  return response;
};

function newApi() {
  let saved: Tokens | null = null;
  const client = new ApiClient(API_URL, {
    load: async () => saved,
    save: async (tokens) => {
      saved = tokens;
    },
  });
  return new FitPulseApi(client, API_URL, SCORING_URL);
}

const signUp = (api: FitPulseApi, name: string) =>
  api.register(`${randomUUID()}@example.com`, 'live-test-password', name);

async function waitForActivities(api: FitPulseApi, squadId: string, count: number) {
  for (let attempt = 0; attempt < 60; attempt++) {
    const board = await api.leaderboard(squadId);
    if (board && board.total_activities >= count) return board;
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  throw new Error(`The leaderboard did not reach ${count} activities.`);
}

test('workouts finished offline are scored exactly once after reconnecting', async () => {
  const api = newApi();
  const user = await signUp(api, 'Asha');
  const squad = await api.createSquad('Live test');
  const store = new WorkoutStore(openTestDatabase());
  const queue = new SyncQueue(store, api, () => user.id);
  const statuses = () => store.history(user.id).map((workout) => workout.status);

  network = 'offline';
  const startedAt = Date.now() - 2 * 60 * 60 * 1000;
  for (const index of [0, 1, 2]) {
    const event_id = randomUUID();
    const started_at = startedAt + index * 30 * 60 * 1000;
    store.start({
      event_id,
      user_id: user.id,
      squad_id: squad.id,
      activity_type: 'RUN',
      started_at,
    });
    store.addPoints(
      Array.from({ length: 101 }, (_, i) => ({
        longitude: 77.5946,
        latitude: 12.97 + i * 1e-4,
        timestamp: started_at + i * 4000,
      })),
    );
    store.finish(event_id, 400, routeDistance(store.points(event_id), 'RUN'));
  }
  const measuredOnPhone = store.history(user.id)[0].distance_meters!;
  expect(await queue.flush()).toBe('offline');
  expect(statuses()).toEqual(['pending', 'pending', 'pending']);

  network = 'answers are lost';
  expect(await queue.flush()).toBe('offline');
  expect(statuses()).toEqual(['pending', 'pending', 'pending']);

  network = 'online';
  expect(await queue.flush()).toBe('done');
  expect(statuses()).toEqual(['synced', 'synced', 'synced']);
  const history = store.history(user.id);
  expect(history[0].distance_meters).toBeCloseTo(measuredOnPhone, 0);

  // Installing the app again starts with an empty database.
  const reinstalled = new WorkoutStore(openTestDatabase());
  reinstalled.restore(user.id, await api.activities());
  expect(reinstalled.history(user.id)).toEqual(history);

  await waitForActivities(api, squad.id, 3);
  // Leave time for a second copy to arrive, if there were one.
  await new Promise((resolve) => setTimeout(resolve, 3000));
  const board = (await api.leaderboard(squad.id)) as Leaderboard;
  expect(board.total_activities).toBe(3);
  expect(board.total_xp).toBe(history.reduce((sum, workout) => sum + workout.xp_earned!, 0));
  expect((await api.memberNames(squad.id)).get(board.members[0].user_id)).toBe('Asha');
}, 60_000);

test('an expired access token is renewed and signing out works', async () => {
  const api = newApi();
  await signUp(api, 'Ravi');
  await api.client.setTokens({
    access_token: 'expired',
    refresh_token: api.client.refreshToken!,
  });
  expect(await Promise.all([api.squads(), api.squads()])).toEqual([[], []]);

  await api.logout();
  await expect(api.squads()).rejects.toMatchObject({ status: 401 });
});

test('a closed loop gives its area to the squad and completes a challenge', async () => {
  const api = newApi();
  const user = await signUp(api, 'Meera');
  const squad = await api.createSquad('Territory test');
  const store = new WorkoutStore(openTestDatabase());
  const queue = new SyncQueue(store, api, () => user.id);

  // A lap of a 1.2 km square at a random place, so that earlier runs do not matter.
  const [longitude, latitude] = [Math.random() * 300 - 150, Math.random() * 60 - 30];
  const corners = [[0, 0], [0.011, 0], [0.011, 0.011], [0, 0.011], [0, 0]];
  const started_at = Date.now() - 2 * 60 * 60 * 1000;
  const event_id = randomUUID();
  store.start({ event_id, user_id: user.id, squad_id: squad.id, activity_type: 'RUN', started_at });
  store.addPoints(
    Array.from({ length: 401 }, (_, i) => {
      const side = Math.min(3, Math.floor(i / 100));
      const share = i / 100 - side;
      const [a, b] = [corners[side], corners[side + 1]];
      return {
        longitude: longitude + a[0] + (b[0] - a[0]) * share,
        latitude: latitude + a[1] + (b[1] - a[1]) * share,
        timestamp: started_at + i * 4000,
      };
    }),
  );
  store.finish(event_id, 1600, 0);
  const now = new Date();
  await api.createChallenge(squad.id, {
    challenge_id: randomUUID(),
    title: 'One lap',
    goal_type: 'ACTIVITIES',
    target: 1,
    // Long enough ago to contain the workout just after midnight too.
    starts_at: new Date(now.getTime() - 20 * 60 * 60 * 1000).toISOString(),
    ends_at: periodOfDays(7, now).ends_at,
  });
  expect(await queue.flush()).toBe('done');

  const box = {
    west: longitude - 0.01,
    south: latitude - 0.01,
    east: longitude + 0.02,
    north: latitude + 0.02,
  };
  let claimed = await api.territories(box);
  for (let attempt = 0; attempt < 60 && claimed.length < 5; attempt++) {
    await new Promise((resolve) => setTimeout(resolve, 500));
    claimed = await api.territories(box);
  }
  expect(claimed.length).toBeGreaterThanOrEqual(5);
  expect(new Set(claimed.map((area) => area.squad_id))).toEqual(new Set([squad.id]));
  await waitForActivities(api, squad.id, 1);
  let [challenge] = await api.challenges(squad.id);
  for (let attempt = 0; attempt < 20 && !challenge?.completed_at; attempt++) {
    await new Promise((resolve) => setTimeout(resolve, 500));
    [challenge] = await api.challenges(squad.id);
  }
  expect(challenge).toMatchObject({ title: 'One lap', progress: 1 });
  expect(challenge.completed_at).not.toBeNull();
}, 60_000);
