import type { HeightReading } from '../modules/height-sensor';

export const START = 1_800_000_000_000;
/** Pressure in hPa at a height in metres, on a day with the given pressure at the ground. */
const pressureAt = (height: number, ground = 1009) => ground * (1 - height / 44_330) ** 5.255;

/** How much steps and a lift shake a phone, in m/s². */
const STEPS = 1.6;
const CALM = 0.15;

/** A phone that is carried around. It sends four readings a second with sensor noise. */
export class Phone {
  private time = START;
  private height = 0;
  private seed = 1;

  constructor(
    private readonly send: (reading: HeightReading) => void,
    private readonly noise = 0.03,
  ) {}

  climb = (height: number, metresPerSecond: number) => this.go(height, metresPerSecond, STEPS);
  ride = (height: number, metresPerSecond: number) => this.go(height, metresPerSecond, CALM);

  private go(height: number, metresPerSecond: number, motion: number) {
    const seconds = Math.abs(height - this.height) / metresPerSecond;
    const from = this.height;
    const steps = Math.max(1, Math.round(seconds * 4));
    for (let i = 1; i <= steps; i++) this.read(from + ((height - from) * i) / steps, motion);
    return this;
  }

  rest(seconds: number, drift = 0) {
    return this.stay(seconds, drift, CALM);
  }

  walk(seconds: number) {
    return this.stay(seconds, 0, STEPS);
  }

  private stay(seconds: number, drift: number, motion: number) {
    const from = this.height;
    for (let i = 1; i <= seconds * 4; i++) this.read(from + (drift * i) / (seconds * 4), motion);
    return this;
  }

  /** The pressure changes at once, as when a door closes. */
  jump(metres: number) {
    this.height += metres;
    return this;
  }

  /** Time passes and the phone moves, but nothing is read. */
  unread(height: number, seconds: number) {
    this.height = height;
    this.time += seconds * 1000;
    return this.rest(2);
  }

  private read(height: number, motion: number) {
    this.height = height;
    this.time += 250;
    // Repeatable noise between -1 and 1.
    this.seed = (this.seed * 48_271) % 2_147_483_647;
    const noise = (this.seed / 2_147_483_647) * 2 - 1;
    this.send({ pressure: pressureAt(height) + noise * this.noise, motion, time: this.time });
  }
}
