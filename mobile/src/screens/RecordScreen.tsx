import { useCallback, useEffect, useMemo, useState } from 'react';
import { Alert, ScrollView, Text, View } from 'react-native';

import { Button, Choices, ErrorText, Stat, styles } from '../components/ui';
import { WorkoutButtons } from '../components/WorkoutButtons';
import { workouts } from '../db';
import type { Workout } from '../db/workouts';
import { formatDistance, formatDuration, formatRise } from '../format';
import { routeDistance } from '../geo';
import { PartList } from '../detect/PartList';
import { measureDistance } from '../detect/measure';
import { PART_LABELS } from '../detect/parts';
import { useParts } from '../detect/useParts';
import { ClimbStats } from '../height/ClimbStats';
import { withoutHills } from '../height/climbs';
import { useClimbs } from '../height/useClimbs';
import { controls } from '../map/MapControls';
import { ReplayPanel, useReplay } from '../map/Replay';
import { RouteMap } from '../map/RouteMap';
import {
  discardWorkout,
  endPause,
  finishWorkout,
  isTracking,
  pauseWorkout,
  resumeWorkout,
  startWorkout,
} from '../recording/recorder';
import { sensing } from '../recording/sensing';
import { workoutSaved } from '../services';
import { ClimbDrawing } from '../stairs/ClimbDrawing';
import { STAIR_GOAL, StairClimb } from '../stairs/StairClimb';
import {
  ACTIVITY_LABELS,
  type ActivityType,
  type RoutePoint,
  usesGps,
} from '../types';
import { useAction } from '../useAction';
import type { Squads } from '../useSquads';

const GOALS = ['0', '10', '20', '40', '80'];

const HINT =
  'Just start and go. FitPulse finds out by itself when you walk, run, cycle, climb stairs or ' +
  'take a lift, and records the distance and height of each part. It goes on with the screen ' +
  'off and without a connection.';
const XP_HINT =
  'You earn 1 XP for every 10 m on foot, 1 XP for every 30 m by bike and 5 XP for every floor ' +
  'you climb. Lifts and vehicles earn nothing.';

interface Props {
  userId: string;
  squads: Squads;
  onFinished: () => void;
  onNeedsSquad: () => void;
}

export function RecordScreen({ userId, squads, onFinished, onNeedsSquad }: Props) {
  const [workout, setWorkout] = useState(() => workouts.current());
  const refresh = useCallback(() => setWorkout(workouts.current()), []);

  if (workout) {
    return (
      <ActiveWorkout
        workout={workout}
        onEnded={(saved) => {
          refresh();
          if (saved) onFinished();
        }}
      />
    );
  }
  return (
    <NewWorkout userId={userId} squads={squads} onStarted={refresh} onNeedsSquad={onNeedsSquad} />
  );
}

interface NewWorkoutProps {
  userId: string;
  squads: Squads;
  onStarted: () => void;
  onNeedsSquad: () => void;
}

function NewWorkout({ userId, squads, onStarted, onNeedsSquad }: NewWorkoutProps) {
  // Without this sensor the app cannot see stairs, so the user counts the floors.
  const [countsByHand] = useState(() => !sensing.hasPressure());
  const [goal, setGoal] = useState(() => String(workouts.getSetting<number>(STAIR_GOAL) ?? 0));
  const { busy, error, run } = useAction();
  const squad = squads.selected;
  const start = (type: ActivityType, squadId: string) =>
    run(async () => {
      await startWorkout(type, squadId, userId);
      onStarted();
    });

  if (!squad) {
    return (
      <View style={styles.screen}>
        <Text style={styles.title}>Join a squad first</Text>
        <Text style={styles.text}>Each workout earns XP for one of your squads.</Text>
        <Button title="Create or join a squad" onPress={onNeedsSquad} />
      </View>
    );
  }
  return (
    <ScrollView contentContainerStyle={styles.screen}>
      <Text style={styles.title}>New activity</Text>
      <Text style={styles.text}>{HINT}</Text>
      <Text style={styles.heading}>Squad</Text>
      <Choices
        options={squads.squads.map(({ id, name }) => ({ value: id, label: name }))}
        value={squad.id}
        onChange={squads.select}
      />
      <Text style={styles.muted}>{XP_HINT}</Text>
      <ErrorText>{error}</ErrorText>
      <Button title="Start" busy={busy} onPress={() => start('MIXED', squad.id)} />
      <Text style={styles.heading}>In one place</Text>
      <Text style={styles.muted}>
        HIIT cannot be detected yet. It earns 10 XP a minute, without your location.
      </Text>
      <Button
        kind="secondary"
        title="Start HIIT"
        disabled={busy}
        onPress={() => start('HIIT', squad.id)}
      />
      {countsByHand && (
        <>
          <Text style={styles.muted}>
            This phone has no air pressure sensor, so stairs are not detected. In a stair climb you
            tap at each floor. Goal in floors:
          </Text>
          <Choices
            options={GOALS.map((value) => ({ value, label: value === '0' ? 'None' : value }))}
            value={goal}
            onChange={(value) => {
              setGoal(value);
              workouts.setSetting(STAIR_GOAL, Number(value));
            }}
          />
          <Button
            kind="secondary"
            title="Start stair climb"
            disabled={busy}
            onPress={() => start('STAIRS', squad.id)}
          />
        </>
      )}
    </ScrollView>
  );
}

interface ActiveWorkoutProps {
  workout: Workout;
  onEnded: (saved: boolean) => void;
}

function ActiveWorkout({ workout, onEnded }: ActiveWorkoutProps) {
  const gps = usesGps(workout.activity_type);
  const [now, setNow] = useState(Date.now);
  const [route, setRoute] = useState<RoutePoint[]>(() => workouts.points(workout.event_id));
  const [paused, setPaused] = useState(() => workouts.isPaused(workout.event_id));
  const replay = useReplay();
  const [lost, setLost] = useState(false);
  // GPS is also off during a pause, but then on purpose.
  const interrupted = lost && !paused;
  const { busy, error, run } = useAction();

  useEffect(() => {
    const check = () => isTracking(workout).then((tracking) => setLost(!tracking));
    void check();
    const clock = setInterval(() => {
      setNow(Date.now());
      // Asking every second shows a new point soon after the phone saves it.
      const last = workouts.points(workout.event_id, { onlyLast: true })[0]?.[2];
      setRoute((shown) =>
        shown.at(-1)?.[2] === last ? shown : workouts.points(workout.event_id),
      );
    }, 1000);
    const checks = setInterval(() => void check(), 3000);
    return () => {
      clearInterval(clock);
      clearInterval(checks);
    };
  }, [workout]);

  const seconds = interrupted ? (route.at(-1)?.[2] ?? 0) : workouts.elapsed(workout, now);
  const { climbs, available } = useClimbs(workout);
  const parts = useParts(workout);
  const pauses = useMemo(() => workouts.pauses(workout), [workout, paused]);
  const isMixed = workout.activity_type === 'MIXED';
  const { measured, total } = useMemo(() => {
    const { metres, total } = measureDistance(parts, route, pauses);
    return { measured: parts.map((part, i) => ({ ...part, metres: metres[i] })), total };
  }, [parts, route, pauses]);
  const up = parts.reduce((sum, part) => sum + part.up, 0);
  const down = parts.reduce((sum, part) => sum + part.down, 0);

  function confirmDiscard() {
    Alert.alert('Discard this workout?', 'It cannot be recovered.', [
      { text: 'Keep', style: 'cancel' },
      {
        text: 'Discard',
        style: 'destructive',
        onPress: () =>
          run(async () => {
            await discardWorkout(workout);
            onEnded(false);
          }),
      },
    ]);
  }

  const finish = () =>
    run(async () => {
      await finishWorkout(workout);
      workoutSaved();
      onEnded(true);
    });

  const pause = () =>
    run(async () => {
      try {
        await pauseWorkout(workout);
      } finally {
        // The clock has stopped even if GPS could not be.
        setPaused(true);
        setNow(Date.now());
        setRoute(workouts.points(workout.event_id));
      }
    });

  const resume = () =>
    run(async () => {
      await endPause(workout);
      setLost(false);
      setNow(Date.now());
      setPaused(false);
    });

  if (workout.activity_type === 'STAIRS') {
    return (
      <StairClimb
        workout={workout}
        seconds={seconds}
        paused={paused}
        busy={busy}
        error={error}
        onPause={pause}
        onResume={resume}
        onFinish={finish}
        onDiscard={confirmDiscard}
      />
    );
  }
  const distance = isMixed ? total : routeDistance(route, workout.activity_type, pauses);
  const current = parts.at(-1);
  return (
    <View style={styles.grow}>
      {gps ? (
        // The replay uses the map that is already there, so it starts at once.
        <RouteMap
          route={route}
          pauses={pauses}
          climbs={climbs}
          parts={parts}
          distance={distance}
          replay={replay.isOpen ? replay.control : null}
        />
      ) : (
        // Without GPS there is no map, so the climb is drawn in a building.
        <View style={[styles.grow, { padding: 16 }]}>
          {climbs.length > 0 && <ClimbDrawing climbs={climbs} />}
        </View>
      )}
      {replay.isOpen ? (
        <ReplayPanel
          replay={replay}
          workout={{ type: workout.activity_type, route, pauses, climbs, parts: measured, seconds }}
          onClose={replay.close}
        />
      ) : (
        <View style={controls.sheet}>
          <Text style={styles.heading}>
            {isMixed && !paused && current
              ? PART_LABELS[current.kind]
              : ACTIVITY_LABELS[workout.activity_type]}
            {paused && ' · Paused'}
          </Text>
          <View style={styles.row}>
            <Stat label="Time" value={formatDuration(seconds)} />
            {gps && <Stat label="Distance" value={formatDistance(distance)} />}
            {formatRise(up, down) !== '' && <Stat label="Height" value={formatRise(up, down)} />}
          </View>
          <PartList parts={measured} isLive={!paused} />
          <ClimbStats climbs={withoutHills(climbs, route)} />
          {!available && (
            <Text style={styles.muted}>
              This phone has no air pressure sensor, so stairs and lifts cannot be shown.
            </Text>
          )}
          {gps && !interrupted && !paused && route.length === 0 && (
            <Text style={styles.muted}>Waiting for a GPS signal. It works best outdoors.</Text>
          )}
          {interrupted && (
            <>
              <Text style={styles.text}>
                Recording stopped because the app was closed. Your route up to then is saved.
              </Text>
              <Button
                kind="secondary"
                title="Continue recording"
                disabled={busy}
                onPress={() =>
                  run(async () => {
                    await resumeWorkout();
                    setLost(false);
                  })
                }
              />
            </>
          )}
          <ErrorText>{error}</ErrorText>
          <WorkoutButtons
            paused={paused}
            busy={busy}
            // After an interruption the workout has to be continued first.
            onPause={interrupted ? undefined : pause}
            onResume={resume}
            onReplay={gps && (distance > 0 || climbs.length > 0) ? replay.open : undefined}
            onFinish={finish}
            onDiscard={confirmDiscard}
          />
        </View>
      )}
    </View>
  );
}
