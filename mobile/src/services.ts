import { api, servers } from './api';
import { workouts } from './db';
import { store } from './store';
import { syncFinished, syncStarted, workoutsChanged } from './store/syncSlice';
import { SyncQueue } from './sync/syncQueue';

const queue = new SyncQueue(workouts, api, () => store.getState().auth.user?.id ?? null);

/** Send waiting workouts now. Safe to call at any time. */
export async function syncNow() {
  const user = store.getState().auth.user;
  if (!user || workouts.pending(user.id, 1).length === 0) return;
  store.dispatch(syncStarted());
  const outcome = await queue.flush();
  store.dispatch(syncFinished(outcome));
  if (outcome === 'done') void servers.wake();
}

/** Tell the screens that saved workouts have changed, then try to send them. */
export function workoutSaved() {
  store.dispatch(workoutsChanged());
  void syncNow();
}
