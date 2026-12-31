import { StyleSheet, Text, View } from 'react-native';

import { Card, styles as ui } from '../components/ui';
import { formatDate, formatDistance, formatFloors } from '../format';
import { FLOOR_METERS } from '../height/climbs';
import { colors } from '../theme';
import { appName } from './brands';
import { ClimbChart } from './ClimbChart';
import type { BandData } from './healthConnect';
import {
  climbed,
  compare,
  type Day,
  describeHeight,
  describeToday,
  describeWeek,
  formatCount,
  weekday,
} from './insights';

const BAR_HEIGHT = 90;

/** Today and the last seven days, with what stands out. */
export function BandDay({ data }: { data: BandData }) {
  const { days, heartRate, sources } = data;
  const hour = new Date().getHours();
  const today = days[days.length - 1];
  const earlier = days.slice(0, -1);
  const height = describeHeight(days);
  const updatedAt = Math.max(...sources.map((source) => source.updatedAt));

  return (
    <>
      <Climb data={data} hour={hour} />
      <Text style={ui.muted}>
        From {sources.map(({ packageName }) => appName(packageName)).join(', ')}
        {updatedAt > 0 && ` · Updated ${formatDate(updatedAt)}`}
      </Text>
      {days.some(({ floors }) => floors > 0) && <Week days={days} />}
      <Card>
        {days.some(({ steps }) => steps > 0) && (
          <Metric
            name="Steps"
            value={formatCount(today.steps)}
            note={compare(today.steps, earlier.map(({ steps }) => steps), hour, formatCount)}
          />
        )}
        {days.some(({ distanceMeters }) => distanceMeters > 0) && (
          <Metric
            name="Distance"
            value={formatDistance(today.distanceMeters)}
            note={compare(
              today.distanceMeters,
              earlier.map(({ distanceMeters }) => distanceMeters),
              hour,
              formatDistance,
            )}
          />
        )}
        <Metric
          name="Heart rate"
          value={heartRate ? `${heartRate.average} bpm` : '–'}
          note={
            heartRate
              ? `Average today, from ${heartRate.min} to ${heartRate.max}`
              : 'Nothing recorded today'
          }
        />
      </Card>
      {height && (
        <Card>
          <Text style={ui.heading}>{height.title}</Text>
          <Text style={ui.text}>{height.text}</Text>
        </Card>
      )}
    </>
  );
}

function Climb({ data: { days, hourlyFloors }, hour }: { data: BandData; hour: number }) {
  const today = days[days.length - 1];
  const floors = Math.round(today.floors);
  const { meters, isMeasured } = climbed(today);
  if (days.every((day) => day.floors === 0)) {
    return (
      <View style={styles.climb}>
        <Text style={styles.unit}>No floors from your band yet</Text>
        <Text style={styles.message}>
          Counting floors needs a band with an air pressure sensor, and an app that shares them.
        </Text>
      </View>
    );
  }
  return (
    <View style={styles.climb}>
      <View style={[ui.row, styles.bottom]}>
        <Text style={styles.unit}>
          <Text style={styles.floors}>{floors}</Text> {floors === 1 ? 'floor' : 'floors'}
        </Text>
        <Text style={styles.meters}>
          {isMeasured ? `${meters} m up` : `about ${meters} m up\n${FLOOR_METERS} m per floor`}
        </Text>
      </View>
      <ClimbChart hourly={hourlyFloors} hour={hour} />
      <Text style={styles.message}>{describeToday(days, hourlyFloors, hour)}</Text>
    </View>
  );
}

function Week({ days }: { days: Day[] }) {
  const most = Math.max(...days.map(({ floors }) => floors));
  const total = days.reduce((sum, { floors }) => sum + Math.round(floors), 0);
  const summary = describeWeek(days);
  return (
    <Card>
      <View style={ui.row}>
        <Text style={ui.heading}>Last 7 days</Text>
        <Text style={ui.muted}>{formatFloors(total)}</Text>
      </View>
      <View style={styles.bars}>
        {days.map(({ date, floors }, i) => (
          <View
            key={date}
            accessible
            accessibilityLabel={`${weekday(date)}, ${formatFloors(Math.round(floors))}`}
            style={styles.day}
          >
            <Text style={styles.count}>{Math.round(floors)}</Text>
            <View
              style={[
                styles.bar,
                { height: Math.max(3, (floors / most) * BAR_HEIGHT) },
                i === days.length - 1 && styles.today,
              ]}
            />
            <Text style={styles.weekday}>{weekday(date).slice(0, 3)}</Text>
          </View>
        ))}
      </View>
      {summary && <Text style={ui.text}>{summary}</Text>}
    </Card>
  );
}

const Metric = ({ name, value, note }: { name: string; value: string; note: string }) => (
  <View style={ui.row}>
    <View style={ui.grow}>
      <Text style={ui.heading}>{name}</Text>
      <Text style={ui.muted}>{note}</Text>
    </View>
    <Text style={ui.statValue}>{value}</Text>
  </View>
);

const styles = StyleSheet.create({
  climb: { padding: 20, gap: 16, borderRadius: 12, backgroundColor: colors.text },
  bottom: { alignItems: 'flex-end' },
  floors: { fontSize: 60, fontWeight: '800', fontVariant: ['tabular-nums'] },
  unit: { fontSize: 20, fontWeight: '600', color: '#fff' },
  meters: { paddingBottom: 10, fontSize: 14, textAlign: 'right', color: '#CBD5E1' },
  message: { fontSize: 16, lineHeight: 23, color: '#fff' },
  bars: { flexDirection: 'row', alignItems: 'flex-end', gap: 8 },
  day: { flex: 1, alignItems: 'center', gap: 6 },
  bar: { alignSelf: 'stretch', borderRadius: 6, backgroundColor: '#A8B5C4' },
  today: { backgroundColor: colors.primary },
  count: { fontSize: 14, fontWeight: '600', color: colors.text },
  weekday: { fontSize: 13, color: colors.muted },
});
