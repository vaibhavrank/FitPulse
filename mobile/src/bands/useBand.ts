import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';

import {
  allowedTypes,
  askToRead,
  type Availability,
  type BandData,
  connect,
  type DataType,
  readBandData,
} from './healthConnect';

/** What the user's bands shared through Health Connect. */
export function useBand() {
  const [availability, setAvailability] = useState<Availability | null>(null);
  const [allowed, setAllowed] = useState<DataType[]>([]);
  const [data, setData] = useState<BandData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const loading = useRef<Promise<void> | null>(null);

  const refresh = useCallback(() => {
    const load = async () => {
      setIsLoading(true);
      try {
        const status = await connect();
        const types = status === 'ready' ? await allowedTypes() : [];
        const read = types.length > 0 ? await readBandData(types) : null;
        setAvailability(status);
        setAllowed(types);
        setData(read);
        setError(null);
      } catch (caught) {
        console.warn('Could not read Health Connect', caught);
        setError('Your band data could not be read. Try again.');
      } finally {
        setIsLoading(false);
        loading.current = null;
      }
    };
    return (loading.current ??= load());
  }, []);

  const allow = useCallback(async () => {
    try {
      await askToRead();
    } catch (caught) {
      console.warn('Could not ask for Health Connect permissions', caught);
      setError('The permissions could not be opened. Try again.');
      return;
    }
    // A load that began before the answer would miss it.
    await loading.current;
    await refresh();
  }, [refresh]);

  // Data arrives while the user is in the app of the band.
  useEffect(() => {
    void refresh();
    const appState = AppState.addEventListener('change', (state) => {
      if (state === 'active') void refresh();
    });
    return () => appState.remove();
  }, [refresh]);

  return { availability, allowed, data, error, isLoading, refresh, allow };
}

export type Band = ReturnType<typeof useBand>;
