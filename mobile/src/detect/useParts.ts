import { useEffect, useState } from 'react';

import type { Workout } from '../db/workouts';
import { sensing } from '../recording/sensing';
import type { Heights } from './measure';
import type { Part } from './parts';

/** Working out hours of movement again each second would waste battery. */
const REFRESH_MS = 2000;

/** The activities of the workout in progress. Recent ones can still change. */
export function useParts(workout: Workout): (Part & Heights)[] {
  const [parts, setParts] = useState(() => sensing.parts(workout.event_id));

  useEffect(() => {
    let last = 0;
    return sensing.onChange(() => {
      if (Date.now() - last < REFRESH_MS) return;
      last = Date.now();
      setParts(sensing.parts(workout.event_id));
    });
  }, [workout.event_id]);

  return parts;
}
