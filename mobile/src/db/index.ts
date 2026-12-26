import { openDatabaseSync } from 'expo-sqlite';

import { WorkoutStore } from './workouts';

export const workouts = new WorkoutStore(openDatabaseSync('fitpulse.db'));
