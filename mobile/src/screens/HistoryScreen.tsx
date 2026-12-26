import { useMemo } from 'react';
import { FlatList, Text, View } from 'react-native';

import { Button, Card, ErrorText, styles } from '../components/ui';
import { workouts } from '../db';
import type { Workout } from '../db/workouts';
import { formatDate, formatDistance, formatDuration } from '../format';
import { syncNow, workoutSaved } from '../services';
import { signOut } from '../session';
import { useAppSelector } from '../store';
import { ACTIVITY_LABELS, type User, usesGps } from '../types';
import { useAction } from '../useAction';

export function HistoryScreen({ user }: { user: User }) {
  const { isSyncing, lastOutcome, revision } = useAppSelector((state) => state.sync);
  const history = useMemo(() => workouts.history(user.id), [user.id, revision]);
  const waiting = history.filter((workout) => workout.status === 'pending').length;
  const { busy, error, run } = useAction();

  return (
    <FlatList
      contentContainerStyle={styles.screen}
      data={history}
      keyExtractor={(workout) => workout.event_id}
      renderItem={({ item }) => <WorkoutCard workout={item} />}
      ListEmptyComponent={<Text style={styles.muted}>Your finished workouts appear here.</Text>}
      ListHeaderComponent={
        <View style={{ gap: 16 }}>
          <Text style={styles.title}>History</Text>
          {waiting > 0 && (
            <Card>
              <Text style={styles.text}>
                {waiting} {waiting === 1 ? 'workout is' : 'workouts are'} saved on this phone and
                will be sent automatically.
                {!isSyncing && lastOutcome === 'offline' && ' FitPulse cannot be reached now.'}
                {!isSyncing && lastOutcome === 'error' && ' The last try failed.'}
              </Text>
              <Button
                kind="secondary"
                title="Send now"
                busy={isSyncing}
                onPress={() => void syncNow()}
              />
            </Card>
          )}
        </View>
      }
      ListFooterComponent={
        <View style={{ gap: 12 }}>
          <Text style={styles.muted}>Signed in as {user.email}</Text>
          <ErrorText>{error}</ErrorText>
          <Button kind="secondary" title="Sign out" busy={busy} onPress={() => run(signOut)} />
        </View>
      }
    />
  );
}

function WorkoutCard({ workout }: { workout: Workout }) {
  const details = [formatDuration(workout.duration_seconds ?? 0)];
  if (usesGps(workout.activity_type)) {
    details.unshift(formatDistance(workout.distance_meters ?? 0));
  }
  return (
    <Card>
      <View style={styles.row}>
        <Text style={styles.heading}>{ACTIVITY_LABELS[workout.activity_type]}</Text>
        <Text style={styles.heading}>{statusLabel(workout)}</Text>
      </View>
      <Text style={styles.muted}>
        {formatDate(workout.started_at)} · {details.join(' · ')}
      </Text>
      {workout.status === 'rejected' && (
        <>
          <ErrorText>{workout.detail ?? 'The server did not accept this workout.'}</ErrorText>
          <Button
            kind="secondary"
            title="Try again"
            onPress={() => {
              workouts.retry(workout.event_id);
              workoutSaved();
            }}
          />
        </>
      )}
    </Card>
  );
}

function statusLabel({ status, xp_earned }: Workout): string {
  if (status === 'synced') return `+${xp_earned ?? 0} XP`;
  return status === 'rejected' ? 'Not accepted' : 'Waiting to send';
}
