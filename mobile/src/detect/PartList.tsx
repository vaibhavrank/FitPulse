import { StyleSheet, Text, View } from 'react-native';

import { formatDistance, formatDuration, formatRise } from '../format';
import { colors } from '../theme';
import { describeFloors } from '../map/story';
import type { MeasuredPart } from './measure';
import { isClimb, PART_COLORS, PART_LABELS } from './parts';

/** During a workout only the latest are shown, because a long list would cover the map. */
const SHOWN = 4;

/** "4 floors up · 00:40" or "0.35 km · ↑ 8 m · 04:10". */
function summarize({ kind, from, to, metres, up, down }: MeasuredPart): string {
  const details = isClimb(kind)
    ? describeFloors(up, down)
    : [metres > 0 ? formatDistance(metres) : '', formatRise(up, down)];
  return [...details, formatDuration(to - from)].filter(Boolean).join(' · ');
}

interface Props {
  parts: MeasuredPart[];
  /** Whether the last part is still going on. */
  isLive?: boolean;
}

/** The activities that the app has found in a workout, in the colours of the map. */
export function PartList({ parts, isLive = false }: Props) {
  if (parts.length === 0) return null;
  const hidden = isLive ? Math.max(0, parts.length - SHOWN) : 0;
  return (
    <View style={own.list}>
      {hidden > 0 && <Text style={own.detail}>{hidden} earlier</Text>}
      {parts.slice(hidden).map((part, i, shown) => {
        const isNow = isLive && i === shown.length - 1;
        const { kind, from } = part;
        return (
          <View key={from} style={own.part}>
            <View style={[own.dot, { backgroundColor: PART_COLORS[kind] }]} />
            <Text style={[own.label, isNow && own.now]}>
              {PART_LABELS[kind]}
              {isNow && ' now'}
            </Text>
            <Text style={own.detail}>{summarize(part)}</Text>
          </View>
        );
      })}
    </View>
  );
}

const own = StyleSheet.create({
  list: { gap: 4 },
  part: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  dot: { width: 12, height: 12, borderRadius: 6 },
  label: { flex: 1, fontSize: 15, color: colors.text },
  now: { fontWeight: '700' },
  detail: { fontSize: 14, color: colors.muted, fontVariant: ['tabular-nums'] },
});
