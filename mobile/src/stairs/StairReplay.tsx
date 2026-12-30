import { useEffect, useMemo, useRef } from 'react';
import { View } from 'react-native';

import { styles } from '../components/ui';
import { type Climb, floorLabel, levelAt, levels } from '../height/climbs';
import { climbReplay } from '../height/replayClock';
import { ReplayPanel, useReplay } from '../map/Replay';
import type { ReplayedPart } from '../map/story';
import { PartList } from '../detect/PartList';
import { ClimbDrawing } from './ClimbDrawing';

interface Props {
  climbs: Climb[];
  /** All activities of the workout, if it had more than stairs. */
  parts?: ReplayedPart[];
  /** Length of the whole workout. */
  seconds: number;
  onClose: () => void;
}

const FRAME_MS = 40;

const NO_PARTS: ReplayedPart[] = [];

/** Replay without a map: of a stair climb, or of a workout that GPS could not follow. */
export function StairReplay({ climbs, parts = NO_PARTS, seconds, onClose }: Props) {
  const replay = useReplay({ isOpen: true });
  const { length, timeAt, partAt } = useMemo(() => climbReplay(climbs, parts), [climbs, parts]);
  const known = useMemo(() => levels(climbs), [climbs]);
  const { playing, speed, seek, onProgress, onParts } = replay.control;
  useEffect(
    () => onParts?.(parts.map(({ from, to }) => [partAt(from), partAt(to)])),
    [parts, partAt],
  );
  const part = useRef(0);
  const tell = useRef(onProgress);
  tell.current = onProgress;

  const show = (next: number, ended: boolean) => {
    part.current = next;
    tell.current({ part: next, seconds: timeAt(next), ended });
  };
  useEffect(() => show(seek.part, false), [seek]);
  useEffect(() => {
    if (!playing) return;
    if (part.current >= 1) part.current = 0;
    let last = Date.now();
    const timer = setInterval(() => {
      const now = Date.now();
      const next = Math.min(1, part.current + (((now - last) / 1000) * speed) / length);
      last = now;
      show(next, next === 1);
    }, FRAME_MS);
    return () => clearInterval(timer);
  }, [playing, speed, length]);

  const now = timeAt(replay.progress.part);
  return (
    <View style={styles.grow}>
      <View style={[styles.grow, { padding: 16 }]}>
        {climbs.length > 0 ? (
          <ClimbDrawing climbs={climbs} until={now} />
        ) : (
          <PartList parts={parts.map((part) => ({ metres: 0, ...part }))} />
        )}
      </View>
      <ReplayPanel
        replay={replay}
        workout={{ type: 'STAIRS', route: [], pauses: [], climbs, parts, seconds }}
        stat={{ label: 'Floor', value: floorLabel(levelAt(known, now)) }}
        onClose={onClose}
      />
    </View>
  );
}
