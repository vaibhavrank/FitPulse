import * as Location from 'expo-location';
import { useCallback, useEffect, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { api } from '../api';
import type { MapBox, Territory } from '../api/fitpulse';
import { ErrorText, styles as ui } from '../components/ui';
import { TerritoryMap } from '../map/TerritoryMap';
import { colors } from '../theme';
import type { Squad } from '../types';

type Center = { latitude: number; longitude: number };

export function MapScreen({ squad }: { squad: Squad | null }) {
  const [center, setCenter] = useState<Center | null>(null);
  const [territories, setTerritories] = useState<Territory[]>([]);
  const [zoomedOut, setZoomedOut] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const latest = useRef(0);

  useEffect(() => {
    // Without a position the map still works; it only starts zoomed out.
    findPosition()
      .then(setCenter)
      .catch(() => {});
  }, []);

  const load = useCallback(async (box: MapBox | null) => {
    const request = ++latest.current;
    setZoomedOut(box === null);
    if (!box) return setTerritories([]);
    try {
      const found = await api.territories(box);
      // The map may have moved again while this was loading.
      if (request !== latest.current) return;
      setTerritories(found);
      setError(null);
    } catch (caught) {
      if (request === latest.current) setError((caught as Error).message);
    }
  }, []);

  return (
    <View style={[ui.screen, ui.grow]}>
      <Text style={ui.title}>Territories</Text>
      <Text style={ui.muted}>
        Finish a run, walk or ride that ends where it began, and your squad takes the area
        inside. The latest squad to go around an area controls it.
      </Text>
      <View style={styles.legend}>
        <View style={[styles.swatch, { backgroundColor: colors.primary }]} />
        <Text style={ui.text}>{squad?.name ?? 'Your squad'}</Text>
        <View style={[styles.swatch, { backgroundColor: colors.rival }]} />
        <Text style={ui.text}>Other squads</Text>
      </View>
      {zoomedOut && <Text style={ui.muted}>Zoom in to see territories.</Text>}
      <ErrorText>{error}</ErrorText>
      <View style={ui.grow}>
        <TerritoryMap
          center={center}
          territories={territories}
          squadId={squad?.id ?? ''}
          onViewChange={load}
        />
      </View>
    </View>
  );
}

async function findPosition(): Promise<Center | null> {
  const { granted } = await Location.requestForegroundPermissionsAsync();
  if (!granted) return null;
  const position =
    (await Location.getLastKnownPositionAsync()) ?? (await Location.getCurrentPositionAsync());
  return { latitude: position.coords.latitude, longitude: position.coords.longitude };
}

const styles = StyleSheet.create({
  legend: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  swatch: { width: 16, height: 16, borderRadius: 4 },
});
