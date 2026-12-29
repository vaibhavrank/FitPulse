import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { api } from '../api';
import { workouts } from '../db';
import {
  areaAround,
  type FloorCount,
  givenFloors,
  type Middle,
  recordedFloors,
  withCount,
} from './floorCounts';

const OWN_COUNTS = 'building_floors';
const readOwn = () => workouts.getSetting<FloorCount[]>(OWN_COUNTS) ?? [];

type Source = 'you' | 'map' | 'others';

/** How many floors a building has, and who said so. */
export function useFloorCounts(middle: Middle | null) {
  const [own, setOwn] = useState(readOwn);
  const [shared, setShared] = useState<FloorCount[]>([]);

  const recorded = useMemo(() => middle && recordedFloors(middle), [middle]);
  const mine = middle && givenFloors(own, middle);
  const others = middle && givenFloors(shared, middle);
  const [floors, source]: [number | null, Source] =
    mine !== null ? [mine, 'you'] : recorded !== null ? [recorded, 'map'] : [others, 'others'];

  const write = useCallback((next: FloorCount[]) => {
    workouts.setSetting(OWN_COUNTS, next);
    setOwn(next);
  }, []);

  const sending = useRef(false);
  const send = useCallback(async () => {
    if (sending.current) return;
    sending.current = true;
    try {
      let next = readOwn().find(({ unsent }) => unsent);
      while (next) {
        const { middle: at, floors: count } = next;
        await api.shareBuildingFloors({ longitude: at[0], latitude: at[1], floors: count });
        // The user may have corrected it while it was on its way.
        const now = readOwn();
        if (givenFloors(now, at) === count) write(withCount(now, { middle: at, floors: count }));
        next = readOwn().find(({ unsent }) => unsent);
      }
    } catch {
      // Without a connection it waits until the map is opened again.
    } finally {
      sending.current = false;
    }
  }, [write]);
  useEffect(() => void send(), [send]);

  // Ask only when this phone does not know, and for an area, not for the building itself.
  const area = middle && mine === null && recorded === null ? JSON.stringify(areaAround(middle)) : null;
  useEffect(() => {
    if (!area) return;
    let current = true;
    api
      .buildingFloors(JSON.parse(area))
      .then((found) => {
        if (!current) return;
        setShared(
          found.map(({ longitude, latitude, floors: count }) => ({
            middle: [longitude, latitude],
            floors: count,
          })),
        );
      })
      // The app then asks the user, as it does for any unknown building.
      .catch(() => {});
    return () => {
      current = false;
    };
  }, [area]);

  function save(count: number) {
    if (!middle) return;
    // What the map already knows is not replaced for everyone by one person's answer.
    const unsent = recorded === null;
    write(withCount(own, { middle, floors: count, unsent }));
    if (unsent) void send();
  }

  return { floors, source, isShared: recorded === null, save };
}
