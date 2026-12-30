import { useEffect, useState } from 'react';
import { ActivityIndicator, View } from 'react-native';

import { api } from '../api';
import { Button, ErrorText, styles } from '../components/ui';
import { workouts } from '../db';
import type { Workout } from '../db/workouts';
import { climbsIn } from '../detect/parts';
import { StairReplay } from '../stairs/StairReplay';
import { type ReplayedWorkout, ReplayPanel, useReplay } from '../map/Replay';
import { RouteMap } from '../map/RouteMap';
import { colors } from '../theme';
import { useAction } from '../useAction';

interface Props {
  workout: Workout;
  onClose: () => void;
}

/** Replay of a finished workout. Once it is sent, only the server has its route, and only the phone its climbs and parts. */
export function ReplayScreen({ workout, onClose }: Props) {
  if (workout.activity_type !== 'STAIRS') {
    return <RouteReplay workout={workout} onClose={onClose} />;
  }
  return (
    <StairReplay
      climbs={workouts.climbs(workout.event_id)}
      seconds={workout.duration_seconds ?? 0}
      onClose={onClose}
    />
  );
}

function RouteReplay({ workout, onClose }: Props) {
  const [replayed, setReplayed] = useState<ReplayedWorkout | null>(null);
  const { error, run } = useAction();

  const load = () =>
    run(async () => {
      const route = workouts.points(workout.event_id);
      const own = workouts.climbs(workout.event_id);
      // Until it is sent, and on workouts without a route, everything is on the phone.
      const isHere =
        route.length > 0 || (own.length > 0 && (workout.distance_meters ?? 0) === 0);
      const saved = isHere
        ? { points: route, pauses: workouts.pauses(workout), climbs: own }
        : await api.route(workout.event_id);
      const parts = workouts.parts(workout.event_id);
      setReplayed({
        type: workout.activity_type,
        route: saved.points,
        pauses: saved.pauses,
        climbs: own.length > 0 ? climbsIn(own, parts) : (saved.climbs ?? []),
        parts,
        seconds: workout.duration_seconds ?? 0,
      });
    });
  useEffect(() => void load(), []);

  if (replayed && replayed.route.length === 0) {
    // Indoors GPS may not have found the phone at all.
    return <StairReplay {...replayed} onClose={onClose} />;
  }
  if (replayed) return <Player workout={replayed} onClose={onClose} />;
  return (
    <View style={[styles.screen, styles.grow, { justifyContent: 'center' }]}>
      {error ? (
        <>
          <ErrorText>{error}</ErrorText>
          <Button title="Try again" onPress={load} />
        </>
      ) : (
        <ActivityIndicator color={colors.primary} />
      )}
      <Button kind="secondary" title="Close" onPress={onClose} />
    </View>
  );
}

function Player({ workout, onClose }: { workout: ReplayedWorkout; onClose: () => void }) {
  const replay = useReplay({ isOpen: true });
  return (
    <View style={styles.grow}>
      <RouteMap
        route={workout.route}
        pauses={workout.pauses}
        climbs={workout.climbs}
        parts={workout.parts}
        distance={0}
        replay={replay.control}
      />
      <ReplayPanel replay={replay} workout={workout} onClose={onClose} />
    </View>
  );
}
