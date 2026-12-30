import { useMemo, useState } from 'react';
import { FlatList, Text, View } from 'react-native';

import { Button, Card, ErrorText, styles } from '../components/ui';
import { workouts } from '../db';
import type { Workout } from '../db/workouts';
import { PartList } from '../detect/PartList';
import { isClimb, titleOf } from '../detect/parts';
import { shareMovement } from '../detect/shareMovement';
import { formatDate, formatDistance, formatDuration, formatFloors, formatRise } from '../format';
import { syncNow, workoutSaved } from '../services';
import { useAppSelector } from '../store';
import { ACTIVITY_LABELS, type User, usesGps } from '../types';
import { useAction } from '../useAction';
import { ReplayScreen } from './ReplayScreen';

export function HistoryScreen({ user }: { user: User }) {
  const { isSyncing, lastOutcome, revision, restoredFor, restoreFailed } = useAppSelector((state) => state.sync);
  const history = useMemo(() => workouts.history(user.id), [user.id, revision]);
  const isRestored = restoredFor === user.id;
  const [replayed, setReplayed] = useState<Workout | null>(null);
  const waiting = history.filter((workout) => workout.status === 'pending').length;

  if (replayed) return <ReplayScreen workout={replayed} onClose={() => setReplayed(null)} />;
  return (
    <FlatList
      contentContainerStyle={styles.screen}
      data={history}
      keyExtractor={(workout) => workout.event_id}
      renderItem={({ item }) => <WorkoutCard workout={item} onReplay={() => setReplayed(item)} />}
      ListEmptyComponent={
        isRestored ? (
          <Text style={styles.muted}>Your finished workouts appear here.</Text>
        ) : undefined
      }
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
          {!isRestored && (
            <Text style={styles.muted}>
              {restoreFailed
                ? 'Your earlier workouts could not be loaded. FitPulse will try again.'
                : 'Loading your earlier workouts...'}
            </Text>
          )}
        </View>
      }
    />
  );
}

function WorkoutCard({ workout, onReplay }: { workout: Workout; onReplay: () => void }) {
  const sharing = useAction();
  const parts = useMemo(() => workouts.parts(workout.event_id), [workout.event_id]);
  const details = [formatDuration(workout.duration_seconds ?? 0)];
  if (usesGps(workout.activity_type)) {
    details.unshift(formatDistance(workout.distance_meters ?? 0));
  }
  if (workout.activity_type === 'STAIRS') {
    details.unshift(formatFloors(workout.floors_climbed ?? 0));
  }
  const rise = formatRise(
    parts.reduce((sum, { up }) => sum + up, 0),
    parts.reduce((sum, { down }) => sum + down, 0),
  );
  if (rise) details.push(rise);
  return (
    <Card>
      <View style={styles.row}>
        <Text style={[styles.heading, { flexShrink: 1 }]}>
          {workout.activity_type === 'MIXED'
            ? titleOf(parts)
            : ACTIVITY_LABELS[workout.activity_type]}
        </Text>
        <Text style={styles.heading}>{statusLabel(workout)}</Text>
      </View>
      <Text style={styles.muted}>
        {formatDate(workout.started_at)} · {details.join(' · ')}
      </Text>
      <PartList parts={parts} />
      {canReplay(workout) && (
        <Button kind="secondary" title="Replay" onPress={onReplay} />
      )}
      {workouts.hasMotion(workout.event_id) && (
        <Button
          kind="secondary"
          title="Share movement data"
          busy={sharing.busy}
          onPress={() => sharing.run(() => shareMovement(workout))}
        />
      )}
      <ErrorText>{sharing.error}</ErrorText>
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

/** The climbs of a stair climb are only on the phone that recorded them. */
function canReplay({ activity_type, event_id, distance_meters }: Workout): boolean {
  if (activity_type === 'STAIRS') return workouts.climbs(event_id).length > 0;
  if (usesGps(activity_type) && (distance_meters ?? 0) > 0) return true;
  return activity_type === 'MIXED' && workouts.parts(event_id).some(({ kind }) => isClimb(kind));
}

function statusLabel({ status, xp_earned }: Workout): string {
  if (status === 'synced') return `+${xp_earned ?? 0} XP`;
  return status === 'rejected' ? 'Not accepted' : 'Waiting to send';
}
