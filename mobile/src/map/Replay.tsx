import { useEffect, useMemo, useRef, useState } from 'react';
import { BackHandler, StyleSheet, Text, View } from 'react-native';

import { Button, Stat, styles } from '../components/ui';
import type { Part } from '../detect/parts';
import { formatDistance, formatDuration } from '../format';
import { distancesAlong } from '../geo';
import type { Climb } from '../height/climbs';
import { colors } from '../theme';
import type { ActivityType, RoutePoint } from '../types';
import { controls } from './MapControls';
import type { ReplayControl, ReplayProgress } from './RouteMap';

const SPEEDS = [1, 2, 0.5];
const START: ReplayProgress = { part: 0, seconds: 0, ended: false };

/** What a replay shows. */
export interface ReplayedWorkout {
  type: ActivityType;
  route: RoutePoint[];
  pauses: number[];
  climbs: Climb[];
  parts: Part[];
  /** Length of the whole workout, which can go on after the last GPS point. */
  seconds: number;
}

/** A replay that plays as soon as it opens. Give `control` to the map and the rest to the panel. */
export function useReplay({ isOpen: opensAtOnce = false } = {}) {
  const [isOpen, setIsOpen] = useState(opensAtOnce);
  const [progress, setProgress] = useState(START);
  const [playing, setPlaying] = useState(true);
  const [speed, setSpeed] = useState(1);
  const [seek, setSeek] = useState({ part: 0, count: 0 });

  const control: ReplayControl = {
    playing,
    speed,
    seek,
    onProgress: (next) => {
      setProgress(next);
      if (next.ended) setPlaying(false);
    },
  };
  return {
    isOpen,
    open: () => {
      setProgress(START);
      setPlaying(true);
      setSpeed(1);
      setSeek({ part: 0, count: 0 });
      setIsOpen(true);
    },
    close: () => setIsOpen(false),
    control,
    progress,
    setPlaying,
    nextSpeed: () => setSpeed(SPEEDS[(SPEEDS.indexOf(speed) + 1) % SPEEDS.length]),
    seekTo: (part: number) => {
      setProgress((shown) => ({ ...shown, part, ended: false }));
      setSeek(({ count }) => ({ part, count: count + 1 }));
    },
  };
}

interface PanelProps {
  replay: ReturnType<typeof useReplay>;
  workout: ReplayedWorkout;
  /** Shown instead of the distance. */
  stat?: { label: string; value: string };
  onClose: () => void;
}

/** Controls below the map during a replay. */
export function ReplayPanel({ replay, workout, stat, onClose }: PanelProps) {
  const { control, progress, setPlaying, nextSpeed, seekTo } = replay;
  const { type, route, pauses, seconds } = workout;
  const distances = useMemo(() => distancesAlong(route, type, pauses), [route, type, pauses]);
  const reached = progress.ended
    ? route.length - 1
    : route.findLastIndex((point) => point[2] <= progress.seconds);
  const wasPlaying = useRef(false);

  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    const back = BackHandler.addEventListener('hardwareBackPress', () => {
      close.current();
      return true;
    });
    return () => back.remove();
  }, []);

  return (
    <View style={controls.sheet}>
      <Text style={styles.heading}>Replay</Text>
      <View style={styles.row}>
        <Stat label="Time" value={formatDuration(progress.ended ? seconds : progress.seconds)} />
        <Stat
          label={stat?.label ?? 'Distance'}
          value={stat?.value ?? formatDistance(distances[reached] ?? 0)}
        />
      </View>
      <Slider
        part={progress.part}
        onStart={() => {
          wasPlaying.current = control.playing || progress.ended;
          setPlaying(false);
        }}
        onMove={seekTo}
        onEnd={() => setPlaying(wasPlaying.current)}
      />
      <View style={styles.row}>
        <View style={styles.grow}>
          <Button kind="secondary" title="Close" onPress={onClose} />
        </View>
        <Button
          kind="secondary"
          title={`${control.speed}×`}
          label={`Speed ${control.speed}. Change speed`}
          onPress={nextSpeed}
        />
        <View style={styles.grow}>
          <Button
            title={control.playing ? 'Stop' : progress.ended ? 'Play again' : 'Play'}
            onPress={() => setPlaying(!control.playing)}
          />
        </View>
      </View>
    </View>
  );
}

interface SliderProps {
  /** From 0 to 1. */
  part: number;
  onStart: () => void;
  onMove: (part: number) => void;
  onEnd: () => void;
}

function Slider({ part, onStart, onMove, onEnd }: SliderProps) {
  const width = useRef(1);
  const clamp = (value: number) => Math.min(1, Math.max(0, value));
  const percent = `${clamp(part) * 100}%` as const;
  return (
    <View
      accessible
      accessibilityRole="adjustable"
      accessibilityLabel="Position in the replay"
      accessibilityValue={{ min: 0, max: 100, now: Math.round(clamp(part) * 100) }}
      accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
      onAccessibilityAction={({ nativeEvent }) =>
        onMove(clamp(part + (nativeEvent.actionName === 'increment' ? 0.1 : -0.1)))
      }
      onLayout={({ nativeEvent }) => {
        width.current = Math.max(1, nativeEvent.layout.width);
      }}
      onStartShouldSetResponder={() => true}
      onMoveShouldSetResponder={() => true}
      onResponderTerminationRequest={() => false}
      onResponderGrant={({ nativeEvent }) => {
        onStart();
        onMove(clamp(nativeEvent.locationX / width.current));
      }}
      onResponderMove={({ nativeEvent }) => onMove(clamp(nativeEvent.locationX / width.current))}
      onResponderRelease={onEnd}
      onResponderTerminate={onEnd}
      style={own.slider}
    >
      <View pointerEvents="none" style={own.track}>
        <View style={[own.done, { width: percent }]} />
        <View style={[own.thumb, { left: percent }]} />
      </View>
    </View>
  );
}

const own = StyleSheet.create({
  slider: { height: 44, justifyContent: 'center' },
  track: { height: 6, borderRadius: 3, backgroundColor: colors.border },
  done: { height: 6, borderRadius: 3, backgroundColor: colors.primary },
  thumb: {
    position: 'absolute',
    top: -8,
    width: 22,
    height: 22,
    marginLeft: -11,
    borderRadius: 11,
    backgroundColor: colors.primary,
  },
});
