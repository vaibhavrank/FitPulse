import { distanceBetween } from '../geo';

export interface Position {
  longitude: number;
  latitude: number;
  /** Milliseconds, like Date.now(). */
  timestamp: number;
  /** Metres per second as GPS measures it, or 0 or null if it cannot. */
  speed: number | null;
}

const WINDOW_MS = 10_000;
/** GPS sends nothing while the user stands still, and little indoors. */
const LOST_MS = 8000;
/** Over a shorter time, GPS errors look like movement. */
const MIN_MS = 5000;

/** Speed over the last seconds. One position can be far off, so it never decides alone. */
export class SpeedMeter {
  private positions: Position[] = [];
  private receivedAt = -Infinity;

  add(positions: Position[], now: number) {
    if (positions.length === 0) return;
    this.receivedAt = now;
    this.positions.push(...positions);
    const end = this.positions[this.positions.length - 1].timestamp;
    this.positions = this.positions.filter(({ timestamp }) => end - timestamp <= WINDOW_MS);
  }

  /** Metres per second, or null while GPS says nothing. */
  read(now: number): number | null {
    if (now - this.receivedAt > LOST_MS) return null;
    // Measured by GPS itself, this is much better than from place to place.
    const measured = this.positions.flatMap(({ speed }) => (speed && speed > 0 ? [speed] : []));
    if (measured.length >= 2) return median(measured);
    const [first, last] = [this.positions[0], this.positions[this.positions.length - 1]];
    const time = last.timestamp - first.timestamp;
    if (time < MIN_MS) return null;
    const metres = distanceBetween(
      [first.longitude, first.latitude, 0],
      [last.longitude, last.latitude, 0],
    );
    return metres / (time / 1000);
  }
}

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
}
