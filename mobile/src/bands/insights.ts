import { formatFloors } from '../format';
import { FLOOR_METERS } from '../height/climbs';

/** What a band recorded on one day. */
export interface Day {
  /** Local date, as YYYY-MM-DD. */
  date: string;
  floors: number;
  elevationMeters: number;
  steps: number;
  distanceMeters: number;
}

const QUTUB_MINAR_METERS = 73;
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
/** Until this hour, a low count means "still to go" instead of "fewer". */
const EVENING = 21;

export function dateKey(date: Date): string {
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export function weekday(key: string): string {
  const [year, month, day] = key.split('-').map(Number);
  return WEEKDAYS[new Date(year, month - 1, day).getDay()];
}

export const formatCount = (count: number) =>
  String(Math.round(count)).replace(/\B(?=(\d{3})+$)/g, ',');

export function formatHour(hour: number): string {
  if (hour % 24 === 0) return 'midnight';
  if (hour === 12) return 'noon';
  return hour < 12 ? `${hour} am` : `${hour - 12} pm`;
}

/** Average of the earlier days with data. A day without data is a gap, not a zero. */
export function usual(earlier: number[]): number | null {
  const known = earlier.filter((value) => value > 0);
  return known.length < 2 ? null : known.reduce((sum, value) => sum + value, 0) / known.length;
}

/** The elevation from the band if it covers the floors, otherwise an estimate from the floors. */
export function climbed({ floors, elevationMeters }: Pick<Day, 'floors' | 'elevationMeters'>) {
  const estimate = floors * FLOOR_METERS;
  const isMeasured = elevationMeters > 0 && elevationMeters >= estimate;
  return { meters: Math.round(isMeasured ? elevationMeters : estimate), isMeasured };
}

/** The two hours with most of the climbing, or null if no two hours stand out. */
export function busiestHours(hourly: number[]) {
  const total = hourly.reduce((sum, floors) => sum + floors, 0);
  let [from, most] = [0, 0];
  for (let hour = 0; hour < 23; hour++) {
    const floors = hourly[hour] + hourly[hour + 1];
    if (floors > most) [from, most] = [hour, floors];
  }
  return total >= 4 && most / total >= 0.4 ? { from, to: from + 2, floors: Math.round(most) } : null;
}

/** "5 more than your usual 9. 7 of them came between 8 am and 10 am." */
export function describeToday(days: Day[], hourly: number[], hour: number): string {
  const today = Math.round(days[days.length - 1].floors);
  const average = usual(days.slice(0, -1).map(({ floors }) => floors));
  const parts: string[] = [];
  if (average !== null) {
    const expected = Math.round(average);
    const extra = today - expected;
    if (extra > 0) parts.push(`${extra} more than your usual ${expected}.`);
    else if (extra === 0) parts.push(`Right at your usual ${expected}.`);
    else if (hour < EVENING) parts.push(`${-extra} to go to reach your usual ${expected}.`);
    else parts.push(`${-extra} fewer than your usual ${expected}.`);
  }
  const busiest = busiestHours(hourly);
  if (busiest) {
    const { from, to, floors } = busiest;
    parts.push(
      `${formatFloors(floors)} came between ${formatHour(from)} and ${formatHour(to)}.`,
    );
  }
  return parts.join(' ') || 'Wear your band for a few days to see how today compares.';
}

export function describeWeek(days: Day[]): string | null {
  const today = Math.round(days[days.length - 1].floors);
  const earlier = days.slice(0, -1).filter(({ floors }) => floors > 0);
  if (earlier.length === 0) return null;
  const best = earlier.reduce((a, b) => (b.floors > a.floors ? b : a));
  const floors = Math.round(best.floors);
  return today > floors
    ? `Your best climbing day this week. ${weekday(best.date)} was next, with ${floors}.`
    : `${weekday(best.date)} is your best climbing day this week, with ${floors}.`;
}

export function compare(
  today: number,
  earlier: number[],
  hour: number,
  format: (value: number) => string,
): string {
  const average = usual(earlier);
  if (average === null) return 'Your usual appears after a few days';
  const percent = Math.round((today / average - 1) * 100);
  if (Math.abs(percent) < 5) return `Close to your usual ${format(average)}`;
  if (percent > 0) return `${percent}% above your usual ${format(average)}`;
  return hour < EVENING
    ? `${format(average - today)} to go to reach your usual`
    : `${-percent}% below your usual ${format(average)}`;
}

export function describeHeight(days: Day[]): { title: string; text: string } | null {
  const meters = days.reduce((sum, day) => sum + climbed(day).meters, 0);
  if (meters < 10) return null;
  const towers = meters / QUTUB_MINAR_METERS;
  const height =
    towers >= 1.05
      ? `${towers.toFixed(1)} times the height`
      : towers >= 0.95
        ? 'the height'
        : `${Math.round(towers * 100)}% of the height`;
  return {
    title: `You climbed ${formatCount(meters)} m this week`,
    text: `That is about ${height} of the Qutub Minar.`,
  };
}
