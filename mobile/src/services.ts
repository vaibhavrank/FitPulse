import { api, servers } from './api';
import { workouts } from './db';
import { store } from './store';
import {
  historyNotRestored,
  historyRestored,
  syncFinished,
  syncStarted,
  workoutsChanged,
} from './store/syncSlice';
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

let restoring = false;

/**
 * Bring back workouts from an earlier install or another phone, once each time the app
 * starts. Safe to call at any time.
 */
export async function restoreHistory() {
  const signedInUser = () => store.getState().auth.user?.id;
  const userId = signedInUser();
  if (!userId || restoring || store.getState().sync.restoredFor === userId) return;
  restoring = true;
  try {
    const activities = await api.activities();
    if (signedInUser() !== userId) return;
    workouts.restore(userId, activities);
    store.dispatch(historyRestored(userId));
  } catch {
    store.dispatch(historyNotRestored());
  } finally {
    restoring = false;
  }
}

/** Tell the screens that saved workouts have changed, then try to send them. */
export function workoutSaved() {
  store.dispatch(workoutsChanged());
  void syncNow();
}
