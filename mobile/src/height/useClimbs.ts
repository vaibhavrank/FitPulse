import { useEffect, useState } from 'react';

import type { Workout } from '../db/workouts';
import { sensing } from '../recording/sensing';
import type { Climb } from './climbs';

/** The stairs and lifts of the workout in progress, and whether this phone can find them. */
export function useClimbs(workout: Workout): { climbs: Climb[]; available: boolean } {
  const [climbs, setClimbs] = useState<Climb[]>(() => sensing.climbsOf(workout.event_id));
  const [available] = useState(() => sensing.hasPressure());

  useEffect(() => {
    let shown = '';
    const refresh = () => {
      const found = sensing.climbsOf(workout.event_id);
      // Movement is saved each second, but drawing the same again would waste battery.
      const now = JSON.stringify(found);
      if (now === shown) return;
      shown = now;
      setClimbs(found);
    };
    refresh();
    return sensing.onChange(refresh);
  }, [workout.event_id]);

  return { climbs, available };
}
