/** Metres of climbing that count as one floor. */
export const CLIMB_PER_FLOOR = 3;

/** The server accepts no more than one floor in this time. */
export const MIN_SECONDS_PER_FLOOR = 3;

/** A smaller change of direction is noise or a landing. */
const TURN_METERS = 1.5;
/** Count a floor slightly early, because readings lag behind and floors differ. */
const EARLY = 0.2;
/** Metres per second going straight up. Fast runners manage about 0.6 on stairs. */
const LIFT_SPEED = 0.8;
/** The speed is measured over this much climbing. */
const SPEED_METERS = 2;
const HISTORY_MS = 10_000;
/** One reading can be far off, for example when a door closes. */
const SMOOTHED_READINGS = 5;

/**
 * Counts floors climbed from air pressure, which falls by about 0.36 hPa a floor.
 *
 * Only changes matter, because the pressure itself depends on the weather. Going down
 * counts nothing, and neither does a lift that is faster than anyone climbs.
 */
export class FloorCounter {
  private readings: number[] = [];
  private history: { height: number; time: number }[] = [];
  private climbing = true;
  private low = 0;
  private peak = 0;
  private counted = 0;

  /** Add a reading in hPa with its time in milliseconds. Returns the new floors climbed. */
  add(pressure: number, time: number): number {
    const last = this.history.at(-1);
    // Readings from before a pause, such as a locked screen, must not be mixed in.
    if (last && time - last.time > HISTORY_MS) this.readings = [];
    this.readings = [...this.readings, toHeight(pressure)].slice(-SMOOTHED_READINGS);
    const height = median(this.readings);
    const inLift = this.speed(height, time) > LIFT_SPEED;
    this.history = [
      ...this.history.filter((entry) => time - entry.time <= HISTORY_MS),
      { height, time },
    ];

    if (!last || inLift) {
      this.startClimb(height);
      return 0;
    }
    if (!this.climbing) {
      this.low = Math.min(this.low, height);
      if (height - this.low < TURN_METERS) return 0;
      this.climbing = true;
      this.counted = 0;
      this.peak = height;
    } else if (this.peak - height > TURN_METERS) {
      this.climbing = false;
      this.low = height;
      return 0;
    }
    if (this.counted === 0) this.low = Math.min(this.low, height);
    this.peak = Math.max(this.peak, height);
    const floors = Math.max(
      this.counted,
      Math.floor((this.peak - this.low) / CLIMB_PER_FLOOR + EARLY),
    );
    const added = floors - this.counted;
    this.counted = floors;
    return added;
  }

  private startClimb(height: number) {
    this.climbing = true;
    this.low = height;
    this.peak = height;
    this.counted = 0;
  }

  /** Speed over the last metres of climbing, or 0 without enough of it. */
  private speed(height: number, time: number): number {
    const below = this.history.findLast((entry) => height - entry.height >= SPEED_METERS);
    return below ? (height - below.height) / ((time - below.time) / 1000) : 0;
  }
}

/** Height in metres in the standard atmosphere. */
const toHeight = (pressure: number) => 44_330 * (1 - (pressure / 1013.25) ** (1 / 5.255));

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
}
