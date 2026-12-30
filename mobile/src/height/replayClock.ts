import type { Climb } from './climbs';

/** Time outside of climbs is cut to this, because nothing moves then in a replay without a map. */
const LONGEST_REST_SECONDS = 5;

/** Replay of climbs without a map: how long it takes to watch, and which moment it shows when. */
export function climbReplay(climbs: Climb[], parts: { from: number; to: number }[] = []) {
  const spans = climbs.map(({ points }) => [points[0][0], points[points.length - 1][0]]);
  const times = [
    ...new Set([
      ...climbs.flatMap(({ points }) => points.map(([seconds]) => seconds)),
      ...parts.flatMap(({ from, to }) => [from, to]),
    ]),
  ].sort((a, b) => a - b);
  let total = 0;
  const clock = times.map((time, i) => {
    if (i === 0) return 0;
    const step = time - times[i - 1];
    const isClimb = spans.some(([from, to]) => times[i - 1] >= from && time <= to);
    return (total += isClimb ? step : Math.min(step, LONGEST_REST_SECONDS));
  });
  return {
    length: Math.min(30, Math.max(6, total / 6)),
    /** Seconds of the workout when a part, from 0 to 1, has been shown. */
    timeAt: (part: number): number => between(clock, times, part * total),
    /** The part of the replay, from 0 to 1, at which a second of the workout is shown. */
    partAt: (seconds: number): number => (total > 0 ? between(times, clock, seconds) / total : 0),
  };
}

/** The value that belongs to a place between known ones. Both lists go up. */
function between(places: number[], values: number[], place: number): number {
  const next = places.findIndex((entry) => entry > place);
  if (next === -1) return values.at(-1) ?? 0;
  if (next === 0) return values[0];
  const share = (place - places[next - 1]) / (places[next] - places[next - 1]);
  return values[next - 1] + (values[next] - values[next - 1]) * share;
}
