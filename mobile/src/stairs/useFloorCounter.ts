import { Barometer } from 'expo-sensors';
import { useEffect, useRef, useState } from 'react';

import { FloorCounter } from './floorCounter';

const READINGS_INTERVAL_MS = 250;

/**
 * Calls `onFloors` with new floors as the phone goes up. Returns whether the phone has
 * the sensor for it, or null while that is unknown. Floors during a pause do not count.
 */
export function useFloorCounter(
  onFloors: (floors: number) => void,
  paused: boolean,
): boolean | null {
  const [available, setAvailable] = useState<boolean | null>(null);
  const callback = useRef(onFloors);
  callback.current = onFloors;

  useEffect(() => {
    let stopped = false;
    let subscription: { remove(): void } | undefined;
    void Barometer.isAvailableAsync()
      .catch(() => false)
      .then((hasSensor) => {
        if (stopped) return;
        setAvailable(hasSensor);
        if (!hasSensor || paused) return;
        const counter = new FloorCounter();
        Barometer.setUpdateInterval(READINGS_INTERVAL_MS);
        subscription = Barometer.addListener(({ pressure }) => {
          const floors = counter.add(pressure, Date.now());
          if (floors > 0) callback.current(floors);
        });
      });
    return () => {
      stopped = true;
      subscription?.remove();
    };
  }, [paused]);

  return available;
}
