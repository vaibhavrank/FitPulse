import * as Location from 'expo-location';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { api } from '../api';
import type { MapBox, Territory } from '../api/fitpulse';
import { Icon } from '../components/Icon';
import { Button, Choice, ErrorText, styles as ui } from '../components/ui';
import { workouts } from '../db';
import { formatDate } from '../format';
import { distanceBetween } from '../geo';
import { type Building, floorChoices, floorName, type MyFloor } from '../map/floors';
import { territoryAt } from '../map/territories';
import { type Position, TerritoryMap } from '../map/TerritoryMap';
import { colors } from '../theme';
import type { Squad } from '../types';

/** Indoor positions are often tens of metres off. Further away, the user has left. */
const SAME_PLACE_METERS = 75;

export function MapScreen({ userId, squad }: { userId: string; squad: Squad | null }) {
  const settingKey = `my_floor:${userId}`;
  const [position, setPosition] = useState<Position | null>(null);
  const [territories, setTerritories] = useState<Territory[]>([]);
  const [zoomedOut, setZoomedOut] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [in3d, setIn3d] = useState(false);
  const [building, setBuilding] = useState<Building | null>(null);
  const [saved, setSaved] = useState(() => workouts.getSetting<MyFloor>(settingKey));
  const [justSet, setJustSet] = useState(false);
  const latest = useRef(0);

  const locate = useCallback(() => {
    // Without a position the map still works; it only starts zoomed out.
    findPosition()
      .then(setPosition)
      .catch(() => {});
  }, []);
  useEffect(locate, [locate]);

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

  // A building picked now comes before the one where the floor was set last.
  const isHere = justSet || (position !== null && saved !== null && isNear(saved.building, position));
  const current = isHere ? saved : null;
  const shown = building ?? current?.building ?? null;
  const floor = building === null ? (current?.floor ?? null) : null;

  function saveFloor(next: MyFloor | null) {
    workouts.setSetting(settingKey, next);
    setSaved(next);
    setJustSet(next !== null);
    setBuilding(null);
  }

  return (
    <View style={ui.grow}>
      <View style={ui.grow}>
        <TerritoryMap
          position={position}
          territories={territories}
          squadId={squad?.id ?? ''}
          in3d={in3d}
          building={shown}
          floor={floor}
          onViewChange={load}
          onBuilding={(found, guessed) => {
            if (!guessed || !shown) setBuilding(found);
          }}
        />
        <View style={styles.top} pointerEvents="box-none">
          <View style={[styles.pill, styles.squad]}>
            <View style={styles.swatch} />
            <Text style={ui.label} numberOfLines={1}>
              {squad?.name ?? 'No squad yet'}
            </Text>
          </View>
          <View style={styles.pill} accessibilityRole="radiogroup">
            {[false, true].map((option) => (
              <Pressable
                key={String(option)}
                accessibilityRole="radio"
                accessibilityState={{ checked: in3d === option }}
                onPress={() => setIn3d(option)}
                style={[styles.view, in3d === option && styles.viewSelected]}
              >
                <Text style={[styles.viewText, in3d === option && styles.viewTextSelected]}>
                  {option ? '3D' : '2D'}
                </Text>
              </Pressable>
            ))}
          </View>
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Centre on me"
          onPress={locate}
          style={[styles.pill, styles.locate]}
        >
          <Icon name="locate" size={22} color={colors.text} />
        </Pressable>
      </View>
      <View style={styles.sheet}>
        <ErrorText>{error}</ErrorText>
        {in3d ? (
          <FloorPicker
            building={shown}
            saved={floor === null ? null : current}
            holder={shown && holderOf(shown, territories, squad)}
            onPick={(picked) =>
              shown && saveFloor({ building: shown, floor: picked, set_at: Date.now() })
            }
            onChange={() => setBuilding(shown)}
            onForget={() => saveFloor(null)}
          />
        ) : (
          <Score territories={territories} squad={squad} zoomedOut={zoomedOut} />
        )}
      </View>
    </View>
  );
}

interface ScoreProps {
  territories: Territory[];
  squad: Squad | null;
  zoomedOut: boolean;
}

/** Who holds the areas in the visible part of the map. */
function Score({ territories, squad, zoomedOut }: ScoreProps) {
  const mine = territories.filter((area) => area.squad_id === squad?.id).length;
  const others = territories.length - mine;
  return (
    <>
      <Text style={styles.title}>On this map</Text>
      {zoomedOut ? (
        <Text style={ui.muted}>Zoom in to see territories.</Text>
      ) : (
        <>
          {territories.length > 0 && (
            <View style={styles.bar}>
              <View style={{ flex: mine, backgroundColor: colors.primary }} />
              <View style={{ flex: others, backgroundColor: colors.rival }} />
            </View>
          )}
          <View style={ui.row}>
            <Text style={[ui.text, styles.side, { color: colors.primary }]}>
              <Text style={styles.count}>{mine}</Text> {squad?.name ?? 'Your squad'}
            </Text>
            <Text style={[ui.text, { color: colors.rival }]}>
              Other squads <Text style={styles.count}>{others}</Text>
            </Text>
          </View>
        </>
      )}
      <Text style={ui.muted}>
        Finish where you began, and your squad takes the area inside your route.
      </Text>
    </>
  );
}

interface FloorPickerProps {
  building: Building | null;
  saved: MyFloor | null;
  holder: string | null;
  onPick: (floor: number) => void;
  onChange: () => void;
  onForget: () => void;
}

function FloorPicker({ building, saved, holder, onPick, onChange, onForget }: FloorPickerProps) {
  if (!building) {
    return (
      <>
        <Text style={styles.title}>Which building are you in?</Text>
        <Text style={ui.muted}>Tap it on the map, then choose your floor.</Text>
      </>
    );
  }
  if (saved) {
    return (
      <>
        <Text style={styles.title}>You are on the {floorName(saved.floor)}</Text>
        <Text style={ui.muted}>
          {holder} You set this on {formatDate(saved.set_at)}. Only you can see it.
        </Text>
        <View style={ui.row}>
          <View style={ui.grow}>
            <Button kind="secondary" title="Change floor" onPress={onChange} />
          </View>
          <View style={ui.grow}>
            <Button kind="secondary" title="Remove" onPress={onForget} />
          </View>
        </View>
      </>
    );
  }
  return (
    <>
      <Text style={styles.title}>Which floor are you on?</Text>
      <Text style={ui.muted}>In the blue building. Tap another one if that is wrong.</Text>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.floors}>
        <View style={styles.floorRow}>
          {floorChoices(building).map((floor) => (
            <Choice
              key={floor}
              label={floor === 0 ? 'Ground' : String(floor)}
              description={floorName(floor)}
              selected={false}
              onPress={() => onPick(floor)}
            />
          ))}
        </View>
      </ScrollView>
    </>
  );
}

function holderOf(building: Building, territories: Territory[], squad: Squad | null): string {
  const area = territoryAt(territories, [building.longitude, building.latitude]);
  if (!area) return 'No squad holds this area yet.';
  return area.squad_id === squad?.id
    ? `${squad.name} holds this area.`
    : 'Another squad holds this area.';
}

const isNear = (building: Building, position: Position) =>
  distanceBetween(
    [building.longitude, building.latitude, 0],
    [position.longitude, position.latitude, 0],
  ) <= SAME_PLACE_METERS;

async function findPosition(): Promise<Position | null> {
  const { granted } = await Location.requestForegroundPermissionsAsync();
  if (!granted) return null;
  const { coords } =
    (await Location.getLastKnownPositionAsync()) ?? (await Location.getCurrentPositionAsync());
  return { latitude: coords.latitude, longitude: coords.longitude, at: Date.now() };
}

const styles = StyleSheet.create({
  top: {
    position: 'absolute',
    top: 16,
    left: 16,
    right: 16,
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 12,
  },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 44,
    borderRadius: 24,
    backgroundColor: colors.card,
    elevation: 4,
    boxShadow: '0 2px 10px rgba(15, 23, 42, 0.16)',
  },
  squad: { flexShrink: 1, gap: 8, paddingHorizontal: 16 },
  swatch: { width: 12, height: 12, borderRadius: 3, backgroundColor: colors.primary },
  view: { width: 48, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  viewSelected: { backgroundColor: colors.text },
  viewText: { fontSize: 15, fontWeight: '700', color: colors.text },
  viewTextSelected: { color: '#fff' },
  locate: { position: 'absolute', right: 16, bottom: 40, width: 48, height: 48, justifyContent: 'center' },
  sheet: {
    gap: 10,
    padding: 20,
    // Room for the raised Record button.
    paddingBottom: 36,
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    backgroundColor: colors.card,
    boxShadow: '0 -4px 16px rgba(15, 23, 42, 0.1)',
  },
  title: { fontSize: 20, fontWeight: '700', color: colors.text },
  bar: { flexDirection: 'row', gap: 3, height: 10, borderRadius: 5, overflow: 'hidden' },
  side: { flexShrink: 1 },
  count: { fontSize: 22, fontWeight: '700' },
  floors: { marginHorizontal: -20, flexGrow: 0 },
  floorRow: { flexDirection: 'row', gap: 8, paddingHorizontal: 20 },
});
