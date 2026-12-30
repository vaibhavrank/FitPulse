import type { LocationObject } from 'expo-location';
import * as TaskManager from 'expo-task-manager';

import { workouts } from '../db';
import { sensing } from './sensing';

export const LOCATION_TASK = 'record-workout';

/** Readings less certain than this would add distance that was never covered. */
const MAX_ACCURACY_METERS = 35;

TaskManager.defineTask<{ locations: LocationObject[] }>(LOCATION_TASK, async ({ data, error }) => {
  if (error) {
    console.warn('Location updates failed:', error.message);
    return;
  }
  const positions = data.locations
    .filter(({ coords }) => (coords.accuracy ?? Infinity) <= MAX_ACCURACY_METERS)
    .map(({ coords, timestamp }) => ({
      longitude: coords.longitude,
      latitude: coords.latitude,
      speed: coords.speed,
      timestamp,
    }));
  workouts.addPoints(positions);
  sensing.addPositions(positions);
});
