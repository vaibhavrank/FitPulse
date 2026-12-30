import type { SensorReading } from '../modules/height-sensor';
import type { Position } from '../src/detect/speed';
import { START } from './phone';

/** How someone moves. Steps swing the phone up and down, the left ones more than the right. */
interface Way {
  /** Steps a minute; 0 for none. */
  steps: number;
  /** Size of a step in m/s². */
  force: number;
  /** Shaking without a rhythm, in m/s². */
  noise: number;
  /** Metres per second to the north. */
  speed: number;
  /** Metres up per second. */
  climb?: number;
  /** Whether GPS reaches the phone. */
  gps?: boolean;
}

export const WAYS = {
  still: { steps: 0, force: 0, noise: 0.05, speed: 0 },
  walk: { steps: 112, force: 5, noise: 0.8, speed: 1.35 },
  run: { steps: 164, force: 11, noise: 2, speed: 2.9 },
  /** On a treadmill or in a hall. */
  runIndoors: { steps: 160, force: 11, noise: 2, speed: 0, gps: false },
  /** In a pocket, pedalling has a rhythm of its own. */
  cycle: { steps: 140, force: 2, noise: 1.2, speed: 5 },
  /** On the handlebar. */
  cycleMounted: { steps: 0, force: 0, noise: 2.5, speed: 6 },
  car: { steps: 0, force: 0, noise: 0.5, speed: 13 },
  upstairs: { steps: 95, force: 4, noise: 1, speed: 0, climb: 0.3, gps: false },
  lift: { steps: 0, force: 0, noise: 0.1, speed: 0, climb: 1.2, gps: false },
} satisfies Record<string, Way>;

const METRES = 111_195;

/** A phone with all its sensors, carried by someone who changes how they move. */
export class Walker {
  time = START;
  private north = 0;
  private height = 0;
  private phase = 0;
  private seed = 7;
  private lastPosition = START;

  constructor(
    private readonly send: (reading: SensorReading) => void,
    private readonly locate: (positions: Position[]) => void,
    private readonly hasPressure = true,
  ) {}

  go(name: keyof typeof WAYS, seconds: number) {
    const { steps, force, noise, speed, climb = 0, gps = true }: Way = WAYS[name];
    for (let i = 0; i < seconds * 4; i++) {
      const samples: number[] = [];
      for (let j = 0; j < 6; j++) {
        const time = this.time + j * 42;
        this.phase += (steps / 60) * 0.042 * 2 * Math.PI;
        const swing = force * (Math.sin(this.phase) + 0.4 * Math.sin(this.phase / 2));
        samples.push(time, 9.81 + swing + noise * 1.7 * this.random());
      }
      this.time += 250;
      this.north += speed / 4;
      this.height += climb / 4;
      // Like the app, GPS says something every 3 seconds, but only after 5 metres.
      const isDue = this.time - this.lastPosition >= Math.max(3000, 5000 / speed);
      if (gps && speed > 0 && isDue) {
        this.lastPosition = this.time;
        this.locate([{
          longitude: 77 + this.random() / 50_000,
          latitude: 28 + this.north / METRES,
          timestamp: this.time,
          speed: speed * (1 + 0.15 * this.random()),
        }]);
      }
      const pressure = 1009 * (1 - this.height / 44_330) ** 5.255 + 0.03 * this.random();
      this.send({
        pressure: this.hasPressure ? pressure : null,
        motion: steps > 0 ? 1.6 : noise,
        samples,
        time: this.time,
      });
    }
    return this;
  }

  /** Repeatable, between -1 and 1. */
  private random() {
    this.seed = (this.seed * 48_271) % 2_147_483_647;
    return (this.seed / 2_147_483_647) * 2 - 1;
  }
}
