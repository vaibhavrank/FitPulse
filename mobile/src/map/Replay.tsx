import { useEffect, useMemo, useRef, useState } from 'react';
import { BackHandler, Pressable, ScrollView, type ScrollViewInstance, StyleSheet, Text, View } from 'react-native';

import { Button, Stat, styles } from '../components/ui';
import { type MeasuredPart, measureDistance } from '../detect/measure';
import { PART_COLORS, PART_LABELS } from '../detect/parts';
import { formatDistance, formatDuration } from '../format';
import { distancesAlong } from '../geo';
import type { Climb } from '../height/climbs';
import { colors } from '../theme';
import type { ActivityType, RoutePoint } from '../types';
import { controls } from './MapControls';
import type { ReplayControl, ReplayProgress } from './RouteMap';
import { describePart, partIndexAt } from './story';

const SPEEDS = [1, 2, 0.5];
const START: ReplayProgress = { part: 0, seconds: 0, ended: false };

/** What a replay shows. */
export interface ReplayedWorkout {
  type: ActivityType;
  route: RoutePoint[];
  pauses: number[];
  climbs: Climb[];
  parts: MeasuredPart[];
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
  const [ranges, setRanges] = useState<[number, number][]>([]);

  const control: ReplayControl = {
    playing,
    speed,
    seek,
    onParts: setRanges,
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
    /** Where in the replay each activity begins and ends. Empty until the map has told. */
    ranges,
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
  const { control, progress, ranges, setPlaying, nextSpeed, seekTo } = replay;
  const { type, route, pauses, climbs, parts, seconds } = workout;
  const distances = useMemo(
    () =>
      type === 'MIXED'
        ? measureDistance(parts, route, pauses).along
        : distancesAlong(route, type, pauses),
    [route, type, pauses, parts],
  );
  const reached = progress.ended
    ? route.length - 1
    : route.findLastIndex((point) => point[2] <= progress.seconds);
  const wasPlaying = useRef(false);
  const now = partIndexAt(parts, progress.seconds);
  // During a jump to another set of parts, the map's answer is still on its way.
  const isTimed = ranges.length === parts.length;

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
      {parts.length > 0 ? (
        <PartNow part={parts[now]} climbs={climbs} />
      ) : (
        <Text style={styles.heading}>Replay</Text>
      )}
      <View style={styles.row}>
        <Stat label="Time" value={formatDuration(progress.ended ? seconds : progress.seconds)} />
        <Stat
          label={stat?.label ?? 'Distance'}
          value={stat?.value ?? formatDistance(distances[reached] ?? 0)}
        />
      </View>
      <Slider
        part={progress.part}
        stretches={isTimed ? ranges.map(([from, to], i) => ({ from, to, color: PART_COLORS[parts[i].kind] })) : []}
        onStart={() => {
          wasPlaying.current = control.playing || progress.ended;
          setPlaying(false);
        }}
        onMove={seekTo}
        onEnd={() => setPlaying(wasPlaying.current)}
      />
      {isTimed && parts.length > 1 && (
        <PartChips parts={parts} now={now} onChoose={(i) => seekTo(justInside(ranges[i]))} />
      )}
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

/** Rounding must not end up in the part before. */
const justInside = ([from, to]: [number, number]) => Math.min(to, from + 0.002);

/** What the user was doing at this moment, from when to when. */
function PartNow({ part, climbs }: { part: MeasuredPart | undefined; climbs: Climb[] }) {
  if (!part) return <Text style={styles.heading}>Start</Text>;
  return (
    <View style={own.now} accessibilityLiveRegion="polite">
      <View style={[own.dot, { backgroundColor: PART_COLORS[part.kind] }]} />
      <Text style={styles.heading}>{PART_LABELS[part.kind]}</Text>
      <Text style={own.detail}>{describePart(part, climbs)}</Text>
    </View>
  );
}

interface ChipsProps {
  parts: MeasuredPart[];
  now: number;
  onChoose: (index: number) => void;
}

/** All activities in their order. A tap jumps to the start of one. */
function PartChips({ parts, now, onChoose }: ChipsProps) {
  const list = useRef<ScrollViewInstance>(null);
  const places = useRef<number[]>([]);
  useEffect(() => {
    // Keeps the current one in sight, with a bit of the one before.
    list.current?.scrollTo({ x: Math.max(0, (places.current[now] ?? 0) - 40), animated: true });
  }, [now]);
  return (
    <ScrollView
      ref={list}
      horizontal
      showsHorizontalScrollIndicator={false}
      style={own.chips}
      contentContainerStyle={own.chipRow}
    >
      {parts.map(({ kind, from }, i) => (
        <Pressable
          key={from}
          accessibilityRole="button"
          accessibilityLabel={`Go to ${PART_LABELS[kind]} at ${formatDuration(from)}`}
          accessibilityState={{ selected: i === now }}
          onLayout={({ nativeEvent }) => {
            places.current[i] = nativeEvent.layout.x;
          }}
          onPress={() => onChoose(i)}
          style={[own.chip, i === now && { backgroundColor: PART_COLORS[kind], borderColor: PART_COLORS[kind] }]}
        >
          <View style={[own.dot, { backgroundColor: i === now ? '#fff' : PART_COLORS[kind] }]} />
          <Text style={[own.chipText, i === now && own.chipTextNow]}>{PART_LABELS[kind]}</Text>
        </Pressable>
      ))}
    </ScrollView>
  );
}

interface SliderProps {
  /** From 0 to 1. */
  part: number;
  /** Coloured stretches of the bar, from 0 to 1. Without any, the bar fills up instead. */
  stretches: { from: number; to: number; color: string }[];
  onStart: () => void;
  onMove: (part: number) => void;
  onEnd: () => void;
}

function Slider({ part, stretches, onStart, onMove, onEnd }: SliderProps) {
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
        {stretches.length === 0 && <View style={[own.done, { width: percent }]} />}
        {stretches.map(({ from, to, color }) => (
          <View
            key={from}
            style={[
              own.stretch,
              {
                left: `${from * 100}%`,
                width: `${Math.max(0, to - from) * 100}%`,
                backgroundColor: color,
              },
            ]}
          />
        ))}
        <View style={[own.thumb, { left: percent }]} />
      </View>
    </View>
  );
}

const own = StyleSheet.create({
  slider: { height: 44, justifyContent: 'center' },
  track: { height: 6, borderRadius: 3, backgroundColor: colors.border },
  /** A thin gap keeps two parts of one colour apart. */
  stretch: {
    position: 'absolute',
    top: -1,
    height: 8,
    borderRadius: 2,
    borderRightWidth: 1,
    borderColor: colors.card,
  },
  now: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  dot: { width: 12, height: 12, borderRadius: 6 },
  detail: {
    flex: 1,
    textAlign: 'right',
    fontSize: 14,
    color: colors.muted,
    fontVariant: ['tabular-nums'],
  },
  chips: { marginHorizontal: -20, flexGrow: 0 },
  chipRow: { gap: 8, paddingHorizontal: 20 },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minHeight: 40,
    paddingHorizontal: 12,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 20,
  },
  chipText: { fontSize: 14, fontWeight: '600', color: colors.text },
  chipTextNow: { color: '#fff' },
  done: { height: 6, borderRadius: 3, backgroundColor: colors.primary },
  thumb: {
    position: 'absolute',
    top: -8,
    width: 22,
    height: 22,
    marginLeft: -11,
    borderRadius: 11,
    borderWidth: 3,
    borderColor: colors.card,
    backgroundColor: colors.primary,
  },
});
