import { useCallback, useEffect, useMemo, useState } from 'react';
import { Alert, ScrollView, Text, View } from 'react-native';

import { Button, Choices, ErrorText, Stat, styles } from '../components/ui';
import { WorkoutButtons } from '../components/WorkoutButtons';
import { workouts } from '../db';
import type { Workout } from '../db/workouts';
import { formatDistance, formatDuration } from '../format';
import { routeDistance } from '../geo';
import { PartList } from '../detect/PartList';
import { partDistance } from '../detect/parts';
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
import { workoutSaved } from '../services';
import { ClimbDrawing } from '../stairs/ClimbDrawing';
import { STAIR_GOAL, StairClimb } from '../stairs/StairClimb';
import {
  ACTIVITY_LABELS,
  ACTIVITY_TYPES,
  type ActivityType,
  type RoutePoint,
  usesGps,
} from '../types';
import { useAction } from '../useAction';
import type { Squads } from '../useSquads';

const GPS_HINT =
  'Your route is recorded with GPS, also when the screen is off or you are offline.';
const GOALS = ['0', '10', '20', '40', '80'];

const CLIMB_HINT = `${GPS_HINT} The app finds walking, running, cycling, stairs and lifts by itself and shows each part. XP still goes by the activity you choose here.`;

const HINTS: Record<ActivityType, string> = {
  RUN: CLIMB_HINT,
  WALK: CLIMB_HINT,
  CYCLING: CLIMB_HINT,
  HIIT: 'HIIT earns XP by time, so your location is not used.',
  STAIRS: 'Each floor you climb earns 5 XP. Lifts are shown but earn nothing. Your location is not used.',
};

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
  const [type, setType] = useState<ActivityType>('RUN');
  const [goal, setGoal] = useState(() => String(workouts.getSetting<number>(STAIR_GOAL) ?? 0));
  const { busy, error, run } = useAction();
  const squad = squads.selected;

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
      <Text style={styles.title}>New workout</Text>
      <Text style={styles.heading}>Activity</Text>
      <Choices
        options={ACTIVITY_TYPES.map((value) => ({ value, label: ACTIVITY_LABELS[value] }))}
        value={type}
        onChange={setType}
      />
      <Text style={styles.heading}>Squad</Text>
      <Choices
        options={squads.squads.map(({ id, name }) => ({ value: id, label: name }))}
        value={squad.id}
        onChange={squads.select}
      />
      {type === 'STAIRS' && (
        <>
          <Text style={styles.heading}>Goal in floors</Text>
          <Choices
            options={GOALS.map((value) => ({ value, label: value === '0' ? 'None' : value }))}
            value={goal}
            onChange={(value) => {
              setGoal(value);
              workouts.setSetting(STAIR_GOAL, Number(value));
            }}
          />
        </>
      )}
      <Text style={styles.muted}>{HINTS[type]}</Text>
      <ErrorText>{error}</ErrorText>
      <Button
        title="Start"
        busy={busy}
        onPress={() =>
          run(async () => {
            await startWorkout(type, squad.id, userId);
            onStarted();
          })
        }
      />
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
  const measured = useMemo(
    () => parts.map((part) => ({ ...part, metres: partDistance(part, route, pauses) })),
    [parts, route, pauses],
  );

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
  const distance = routeDistance(route, workout.activity_type, pauses);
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
          workout={{ type: workout.activity_type, route, pauses, climbs, parts, seconds }}
          onClose={replay.close}
        />
      ) : (
        <View style={controls.sheet}>
          <Text style={styles.heading}>
            {ACTIVITY_LABELS[workout.activity_type]}
            {paused && ' · Paused'}
          </Text>
          <View style={styles.row}>
            <Stat label="Time" value={formatDuration(seconds)} />
            {gps && <Stat label="Distance" value={formatDistance(distance)} />}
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
