import { api } from './api';
import { workouts } from './db';
import { phone } from './push';
import { finishWorkout } from './recording/recorder';
import { store } from './store';
import { signedIn, signedOut } from './store/authSlice';
import type { User } from './types';

const USER = 'user';

/** Read the saved session. Works offline, because the user is saved too. */
export async function restoreSession() {
  api.client.onSessionEnded = () => store.dispatch(signedOut());
  const user = workouts.getSetting<User>(USER);
  const hasTokens = await api.client.restoreSession().catch(() => false);
  store.dispatch(user && hasTokens ? signedIn(user) : signedOut());
}

export async function signIn(email: string, password: string) {
  await enter(await api.login(email, password));
}

export async function signUp(email: string, password: string, displayName: string) {
  await enter(await api.register(email, password, displayName));
}

export async function signOut() {
  if (workouts.current()) throw new Error('Finish or discard your workout first.');
  await phone.unregister();
  await api.logout();
  store.dispatch(signedOut());
}

async function enter(user: User) {
  // If the session of another user ended during a workout, save it for them.
  const current = workouts.current();
  if (current && current.user_id !== user.id) await finishWorkout(current);
  workouts.setSetting(USER, user);
  store.dispatch(signedIn(user));
}
