import { useEffect, useRef, useState } from 'react';

import { type HeightReading, HeightSensor } from '../../modules/height-sensor';
import { workouts } from '../db';
import type { Workout } from '../db/workouts';
import type { Climb } from './climbs';
import { ClimbTracker } from './climbTracker';

const hasSensor = () => {
  try {
    return HeightSensor?.isAvailable() ?? false;
  } catch {
    return false;
  }
};

/**
 * Records the stairs and lifts of a workout, also while the screen is off. `onReading`
 * gets every reading. Nothing is recorded during a pause, or while `enabled` is false.
 */
export function useClimbs(
  workout: Workout,
  { enabled, onReading }: { enabled: boolean; onReading?: (reading: HeightReading) => void },
) {
  const [climbs, setClimbs] = useState<Climb[]>(() => workouts.climbs(workout.event_id));
  const [available] = useState(hasSensor);
  const callback = useRef(onReading);
  callback.current = onReading;

  useEffect(() => {
    if (!enabled || !available) return;
    const tracker = new ClimbTracker();
    const subscription = HeightSensor?.addListener('reading', (reading) => {
      callback.current?.(reading);
      const update = tracker.add(reading);
      if (!update) return;
      workouts.addClimb(workout.event_id, update);
      setClimbs(workouts.climbs(workout.event_id));
    });
    return () => subscription?.remove();
  }, [workout.event_id, enabled, available]);

  return { climbs, available };
}
