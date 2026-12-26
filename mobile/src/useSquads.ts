import { useCallback, useEffect, useState } from 'react';

import { api } from './api';
import { workouts } from './db';
import type { Squad } from './types';

/** The user's squads and the chosen one, saved so that both work offline. */
export function useSquads(userId: string) {
  const [squads, setSquads] = useState<Squad[]>(
    () => workouts.getSetting<Squad[]>(`squads:${userId}`) ?? [],
  );
  const [selectedId, setSelectedId] = useState<string | null>(() =>
    workouts.getSetting<string>(`squad:${userId}`),
  );

  const select = useCallback(
    (id: string) => {
      workouts.setSetting(`squad:${userId}`, id);
      setSelectedId(id);
    },
    [userId],
  );

  const reload = useCallback(async () => {
    const latest = await api.squads();
    workouts.setSetting(`squads:${userId}`, latest);
    setSquads(latest);
  }, [userId]);

  useEffect(() => {
    // Without a connection the saved list stays in use.
    reload().catch(() => {});
  }, [reload]);

  const selected = squads.find((squad) => squad.id === selectedId) ?? squads[0] ?? null;
  return { squads, selected, select, reload };
}

export type Squads = ReturnType<typeof useSquads>;
