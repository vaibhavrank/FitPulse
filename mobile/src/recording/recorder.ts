import { randomUUID } from 'expo-crypto';
import * as Location from 'expo-location';
import { PermissionsAndroid } from 'react-native';

import { workouts } from '../db';
import type { Workout } from '../db/workouts';
import { measureDistance } from '../detect/measure';
import { routeDistance } from '../geo';
import { type ActivityType, usesGps } from '../types';
import { LOCATION_TASK } from './locationTask';
import { sensing } from './sensing';

/** Start recording. Throws a message for the user if GPS cannot be used. */
export async function startWorkout(type: ActivityType, squadId: string, userId: string) {
  if (usesGps(type)) await requireGps();
  const eventId = randomUUID();
  workouts.start({
    event_id: eventId,
    user_id: userId,
    squad_id: squadId,
    activity_type: type,
    started_at: Date.now(),
  });
  try {
    if (usesGps(type)) await startTracking();
  } catch (error) {
    workouts.discard(eventId);
    throw error;
  }
  sensing.update();
}

/** True while GPS runs, or when the workout does not need it. */
export async function isTracking(workout: Workout): Promise<boolean> {
  return !usesGps(workout.activity_type) || Location.hasStartedLocationUpdatesAsync(LOCATION_TASK);
}

/** Continue after Android closed the app or the phone restarted. */
export async function resumeWorkout() {
  await requireGps();
  await startTracking();
}

/** Stop the clock and GPS. */
export async function pauseWorkout(workout: Workout) {
  workouts.pause(workout.event_id, Date.now());
  sensing.update();
  await stopTracking();
}

export async function endPause(workout: Workout) {
  // If GPS cannot start, the workout stays paused.
  if (usesGps(workout.activity_type)) await resumeWorkout();
  workouts.resume(workout.event_id, Date.now());
  sensing.update();
}

export async function finishWorkout(workout: Workout) {
  const interrupted = !workouts.isPaused(workout.event_id) && !(await isTracking(workout));
  await stopTracking();
  const route = workouts.points(workout.event_id);
  // After an interruption nobody knows when the workout ended, so use the last point.
  const seconds = interrupted
    ? (route.at(-1)?.[2] ?? 1)
    : workouts.elapsed(workout, Date.now());
  const parts = sensing.parts(workout.event_id);
  const pauses = workouts.pauses(workout);
  const { metres, total } = measureDistance(parts, route, pauses);
  const distance =
    workout.activity_type === 'MIXED' ? total : routeDistance(route, workout.activity_type, pauses);
  // Before the workout is ready to be sent, because it is sent with its parts.
  workouts.saveParts(workout.event_id, parts.map((part, i) => ({ ...part, metres: metres[i] })));
  workouts.finish(workout.event_id, seconds, distance);
  sensing.update();
}

export async function discardWorkout(workout: Workout) {
  await stopTracking();
  workouts.discard(workout.event_id);
  sensing.update();
}

async function requireGps() {
  const { granted, android } = await Location.requestForegroundPermissionsAsync();
  if (!granted) throw new Error('FitPulse needs your location to measure this workout.');
  if (android?.accuracy === 'coarse') {
    throw new Error('Allow precise location, so that FitPulse can measure your route.');
  }
  if (!(await Location.hasServicesEnabledAsync())) {
    throw new Error('Turn on location on your phone, then start again.');
  }
  // Recording also works if this is refused; only its notification is then hidden.
  await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS);
}

function startTracking() {
  return Location.startLocationUpdatesAsync(LOCATION_TASK, {
    accuracy: Location.Accuracy.BestForNavigation,
    timeInterval: 3000,
    distanceInterval: 5,
    // Keeps recording with the screen off or another app open.
    foregroundService: {
      notificationTitle: 'Recording your workout',
      notificationBody: 'Open FitPulse to see your route or finish.',
      notificationColor: '#0F766E',
    },
  });
}

async function stopTracking() {
  if (await Location.hasStartedLocationUpdatesAsync(LOCATION_TASK)) {
    await Location.stopLocationUpdatesAsync(LOCATION_TASK);
  }
}
