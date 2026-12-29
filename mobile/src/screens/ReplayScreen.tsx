import { useEffect, useState } from 'react';
import { ActivityIndicator, View } from 'react-native';

import { api } from '../api';
import { Button, ErrorText, styles } from '../components/ui';
import { workouts } from '../db';
import type { Workout } from '../db/workouts';
import { type ReplayedWorkout, ReplayPanel, useReplay } from '../map/Replay';
import { RouteMap } from '../map/RouteMap';
import { colors } from '../theme';
import { useAction } from '../useAction';

interface Props {
  workout: Workout;
  onClose: () => void;
}

/** Replay of a finished workout. Once it is sent, only the server has its route. */
export function ReplayScreen({ workout, onClose }: Props) {
  const [replayed, setReplayed] = useState<ReplayedWorkout | null>(null);
  const { error, run } = useAction();

  const load = () =>
    run(async () => {
      const route = workouts.points(workout.event_id);
      const saved =
        route.length > 0
          ? { points: route, pauses: workouts.pauses(workout) }
          : await api.route(workout.event_id);
      setReplayed({
        type: workout.activity_type,
        route: saved.points,
        pauses: saved.pauses,
        seconds: workout.duration_seconds ?? 0,
      });
    });
  useEffect(() => void load(), []);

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
        distance={0}
        replay={replay.control}
      />
      <ReplayPanel replay={replay} workout={workout} onClose={onClose} />
    </View>
  );
}
