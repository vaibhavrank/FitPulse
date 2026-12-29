import type { HeightReading } from '../../modules/height-sensor';

/** One reading can be far off, for example when a door closes. */
const SMOOTHED_READINGS = 5;
/** Below this, in m/s², nobody is walking. Steps shake a phone by 1 or more, a lift by about 0.2. */
const CALM = 0.5;
/** Metres per second going straight up. Fast runners manage about 0.6 on stairs. */
const LIFT_SPEED = 0.8;
/** A slower change without any steps is still noise, or the weather. */
const SLOW_LIFT_SPEED = 0.25;
/** Share of the time without steps from which it must be a lift. */
const LIFT_CALM = 0.8;

export interface Height {
  height: number;
  time: number;
  /** Whether the phone hardly moves. False if the phone cannot tell. */
  calm: boolean;
}

/** Turns readings into metres. Only changes of height mean something; the rest is weather. */
export class HeightSmoother {
  private readings: number[] = [];
  private last = -Infinity;

  constructor(private readonly forgetAfterMs: number) {}

  add({ pressure, motion, time }: HeightReading): Height {
    // Readings from before a pause must not be mixed in.
    if (time - this.last > this.forgetAfterMs) this.readings = [];
    this.last = time;
    this.readings = [...this.readings, toHeight(pressure)].slice(-SMOOTHED_READINGS);
    return { height: median(this.readings), time, calm: motion !== null && motion < CALM };
  }
}

/** Whether a lift caused a change of height, given all heights from its start to its end. */
export function isLift(heights: Height[]): boolean {
  const [first, last] = [heights[0], heights[heights.length - 1]];
  const seconds = (last.time - first.time) / 1000;
  if (seconds <= 0) return false;
  const speed = Math.abs(last.height - first.height) / seconds;
  const calm = heights.filter((entry) => entry.calm).length / heights.length;
  // After a gap in the readings, nobody knows whether there were steps.
  const isKnown = heights.length >= 5;
  return speed > LIFT_SPEED || (isKnown && calm >= LIFT_CALM && speed > SLOW_LIFT_SPEED);
}

/** Height in metres in the standard atmosphere. */
const toHeight = (pressure: number) => 44_330 * (1 - (pressure / 1013.25) ** (1 / 5.255));

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
}
