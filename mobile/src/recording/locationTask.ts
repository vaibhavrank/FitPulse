import type { LocationObject } from 'expo-location';
import * as TaskManager from 'expo-task-manager';

import { workouts } from '../db';

export const LOCATION_TASK = 'record-workout';

/** Readings less certain than this would add distance that was never covered. */
const MAX_ACCURACY_METERS = 35;

TaskManager.defineTask<{ locations: LocationObject[] }>(LOCATION_TASK, async ({ data, error }) => {
  if (error) {
    console.warn('Location updates failed:', error.message);
    return;
  }
  workouts.addPoints(
    data.locations
      .filter(({ coords }) => (coords.accuracy ?? Infinity) <= MAX_ACCURACY_METERS)
      .map(({ coords, timestamp }) => ({
        longitude: coords.longitude,
        latitude: coords.latitude,
        timestamp,
      })),
  );
});
