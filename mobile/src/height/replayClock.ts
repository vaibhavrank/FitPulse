import type { Climb } from './climbs';

/** Rests between climbs are cut to this, because nothing moves then. */
const LONGEST_REST_SECONDS = 5;

/** Replay of climbs without a map: how long it takes to watch, and which moment it shows when. */
export function climbReplay(climbs: Climb[]) {
  const times = climbs.flatMap(({ points }) => points.map(([seconds]) => seconds));
  const starts = new Set(climbs.map(({ points }) => points[0][0]));
  let total = 0;
  const clock = times.map((time, i) => {
    const step = i === 0 ? 0 : time - times[i - 1];
    return (total += starts.has(time) ? Math.min(step, LONGEST_REST_SECONDS) : step);
  });
  return {
    length: Math.min(30, Math.max(6, total / 6)),
    /** Seconds of the workout when a part, from 0 to 1, has been shown. */
    timeAt(part: number): number {
      const value = part * total;
      const next = clock.findIndex((entry) => entry > value);
      if (next <= 0) return next === 0 ? times[0] : (times.at(-1) ?? 0);
      const share = (value - clock[next - 1]) / (clock[next] - clock[next - 1]);
      return times[next - 1] + (times[next] - times[next - 1]) * share;
    },
  };
}
