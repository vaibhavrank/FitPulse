/** Acceleration in m/s², whichever way the phone is held, at a time in milliseconds. */
export type MotionSample = [time: number, acceleration: number];

/** How the phone moved in the last seconds. */
export interface Motion {
  /** Steps a minute, or null without a rhythm like that of steps. */
  cadence: number | null;
  /** How much the phone shook, in m/s². */
  shake: number;
}

/** Long enough for several steps, and short enough to notice a change soon. */
const WINDOW_MS = 5000;
/** Phones deliver readings unevenly, so they are first put 40 ms apart. */
const SPACING_MS = 40;
const LENGTH = WINDOW_MS / SPACING_MS;
/** Steps come at least 85 and at most 215 times a minute. Here in samples between them. */
const [SHORTEST, LONGEST] = [7, 17.6];
/** How alike the movement must be to that two steps before. From -1 to 1. */
const MIN_RHYTHM = 0.35;
/** A weaker rhythm than this is a hand, an engine or noise. In m/s². */
const MIN_SHAKE = 0.6;
/** Twice the true time between steps fits nearly as well, so the shortest good one counts. */
const NEARLY = 0.8;

/** Finds the rhythm of steps in the movement of the phone, in a pocket, hand or bag. */
export class StepMeter {
  private samples: MotionSample[] = [];

  add(samples: MotionSample[]) {
    this.samples.push(...samples);
    const end = this.samples.at(-1)?.[0] ?? 0;
    const first = this.samples.findIndex(([time]) => time >= end - WINDOW_MS - SPACING_MS);
    if (first > 0) this.samples.splice(0, first);
  }

  /** Null until there are enough samples. */
  read(): Motion | null {
    const values = evenly(this.samples);
    if (!values) return null;
    const mean = values.reduce((sum, value) => sum + value, 0) / LENGTH;
    const moves = values.map((value) => value - mean);
    const power = moves.reduce((sum, value) => sum + value * value, 0) / LENGTH;
    const shake = Math.sqrt(power);
    return { shake, cadence: shake < MIN_SHAKE ? null : cadenceOf(moves, power) };
  }
}

function cadenceOf(moves: number[], power: number): number | null {
  // How alike the movement is to that some samples before.
  const alike = Array.from({ length: Math.ceil(2 * LONGEST) + 2 }, (_, lag) => {
    let sum = 0;
    for (let i = lag; i < LENGTH; i++) sum += moves[i] * moves[i - lag];
    return sum / (LENGTH - lag) / power;
  });
  const at = (lag: number) => {
    const low = Math.floor(lag);
    return alike[low] + (alike[low + 1] - alike[low]) * (lag - low);
  };
  // In a pocket the left and right step feel different, but every second one is the same.
  const fits: { lag: number; fit: number }[] = [];
  for (let lag = SHORTEST; lag <= LONGEST; lag += 0.25) {
    if (at(2 * lag) >= MIN_RHYTHM) fits.push({ lag, fit: at(2 * lag) + 0.5 * at(lag) });
  }
  const best = Math.max(...fits.map(({ fit }) => fit));
  const isPeak = (i: number) =>
    fits[i].fit >= (fits[i - 1]?.fit ?? -1) && fits[i].fit >= (fits[i + 1]?.fit ?? -1);
  const found = fits.find(({ fit }, i) => fit >= NEARLY * best && isPeak(i));
  return found ? 60_000 / (found.lag * SPACING_MS) : null;
}

/** The last seconds as evenly spaced values, or null if too much is missing. */
function evenly(samples: MotionSample[]): number[] | null {
  const end = samples.at(-1)?.[0] ?? 0;
  if (samples.length < LENGTH / 3 || samples[0][0] > end - WINDOW_MS + 5 * SPACING_MS) return null;
  const values: number[] = [];
  let next = 0;
  for (let i = 1; i <= LENGTH; i++) {
    const time = end - WINDOW_MS + i * SPACING_MS;
    while (next < samples.length - 1 && samples[next][0] < time) next++;
    const [to, value] = samples[next];
    const [from, earlier] = samples[Math.max(0, next - 1)];
    const part = to > from ? Math.min(1, Math.max(0, (time - from) / (to - from))) : 1;
    values.push(earlier + (value - earlier) * part);
  }
  return values;
}
