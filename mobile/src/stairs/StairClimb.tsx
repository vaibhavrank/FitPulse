import { useKeepAwake } from 'expo-keep-awake';
import { useEffect, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { Button, ErrorText, Stat, styles } from '../components/ui';
import { WorkoutButtons } from '../components/WorkoutButtons';
import { workouts } from '../db';
import type { Workout } from '../db/workouts';
import { formatDuration, formatFloors } from '../format';
import { type Climb, totals } from '../height/climbs';
import { useClimbs } from '../height/useClimbs';
import { colors } from '../theme';
import { ClimbDrawing } from './ClimbDrawing';
import { CLIMB_PER_FLOOR, FloorCounter, MIN_SECONDS_PER_FLOOR } from './floorCounter';
import { StairReplay } from './StairReplay';

export const STAIR_GOAL = 'stair_goal';

interface Props {
  workout: Workout;
  seconds: number;
  paused: boolean;
  busy: boolean;
  error: string | null;
  onPause: () => void;
  onResume: () => void;
  onFinish: () => void;
  onDiscard: () => void;
}

export function StairClimb({
  workout,
  seconds,
  paused,
  busy,
  error,
  onPause,
  onResume,
  onFinish,
  onDiscard,
}: Props) {
  // Climbers look at the floors often.
  useKeepAwake();
  const [floors, setFloors] = useState(workout.floors_climbed ?? 0);
  const [goal] = useState(() => workouts.getSetting<number>(STAIR_GOAL) ?? 0);
  const addFloors = (added: number) => {
    // On disk first, so that closing the app loses nothing.
    workouts.addFloors(workout.event_id, added);
    setFloors(workouts.current()?.floors_climbed ?? 0);
  };
  const counter = useRef(new FloorCounter());
  useEffect(() => {
    // Floors do not count across a pause.
    if (!paused) counter.current = new FloorCounter();
  }, [paused]);
  const { climbs, available: counts } = useClimbs(workout, {
    enabled: !paused,
    onReading: (reading) => {
      const added = counter.current.add(reading);
      if (added > 0) addFloors(added);
    },
  });
  const [replaying, setReplaying] = useState(false);
  const { lift } = totals(climbs);

  if (replaying) {
    return <StairReplay climbs={climbs} seconds={seconds} onClose={() => setReplaying(false)} />;
  }

  return (
    <View style={[styles.screen, styles.grow]}>
      <View style={own.banner}>
        <Text style={own.bannerTitle}>{paused ? 'Stair climb · Paused' : 'Stair climb'}</Text>
        <Text style={own.bannerText}>{progress(floors, goal)}</Text>
      </View>
      <ClimbDrawing climbs={shownClimbs(climbs, floors)} />
      <View style={styles.row}>
        <View style={own.count}>
          <Text style={own.number}>{floors}</Text>
          <Text style={styles.heading}>{floors === 1 ? 'floor' : 'floors'} climbed</Text>
        </View>
        <Button
          kind="secondary"
          title="−1"
          label="Take one floor away"
          disabled={floors === 0}
          onPress={() => addFloors(-1)}
        />
        <Button
          kind="secondary"
          title="+1"
          label="Add one floor"
          // The server refuses climbs faster than this.
          disabled={(floors + 1) * MIN_SECONDS_PER_FLOOR > seconds}
          onPress={() => addFloors(1)}
        />
      </View>
      <View style={styles.row}>
        <Stat label="Time" value={formatDuration(seconds)} />
        <Stat label="Height gained" value={`${floors * CLIMB_PER_FLOOR} m`} />
        {lift > 0 && <Stat label="By lift" value={`${Math.round(lift)} m`} />}
      </View>
      <Text style={styles.muted}>
        {paused
          ? 'Floors are not counted while the workout is paused.'
          : counts
            ? 'Floors are counted as you climb, but not in a lift. Correct the number if it is wrong.'
            : 'This phone has no air pressure sensor. Tap +1 at each floor.'}
      </Text>
      <ErrorText>{error}</ErrorText>
      <WorkoutButtons
        paused={paused}
        busy={busy}
        onPause={onPause}
        onResume={onResume}
        onReplay={climbs.length > 0 ? () => setReplaying(true) : undefined}
        onFinish={onFinish}
        onDiscard={onDiscard}
      />
    </View>
  );
}

/** Without a sensor, the drawing goes up a floor with each tap. */
const shownClimbs = (climbs: Climb[], floors: number): Climb[] =>
  climbs.length > 0 || floors === 0
    ? climbs
    : [{ kind: 'stairs', points: [[0, 0], [1, floors * CLIMB_PER_FLOOR]] }];

function progress(floors: number, goal: number): string {
  if (goal === 0) return 'No goal set';
  if (floors >= goal) return `You reached your goal of ${formatFloors(goal)}`;
  return `${formatFloors(goal - floors)} to go to your goal of ${goal}`;
}

const own = StyleSheet.create({
  banner: { padding: 14, borderRadius: 16, backgroundColor: colors.text },
  bannerTitle: { fontSize: 16, fontWeight: '600', color: '#fff' },
  bannerText: { fontSize: 14, color: '#CBD5E1' },
  count: { flex: 1, flexDirection: 'row', alignItems: 'baseline', gap: 8 },
  number: {
    fontSize: 52,
    lineHeight: 56,
    fontWeight: '700',
    color: colors.text,
    fontVariant: ['tabular-nums'],
  },
});
