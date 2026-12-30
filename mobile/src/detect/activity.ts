/**
 * Works out what the user does from step rhythm, shaking and speed.
 *
 * Each second, every activity gets a score for how well it explains what the phone
 * noticed. The answer is the most likely sequence of activities over the whole workout
 * (the Viterbi algorithm), in which changing costs something. So one odd second changes
 * nothing, and seconds that were unclear at first are corrected by what follows.
 */

export const GROUND_KINDS = ['still', 'walk', 'run', 'cycle', 'vehicle'] as const;
export type GroundKind = (typeof GROUND_KINDS)[number];

/** What the phone noticed at one moment of the workout. */
export interface Moment {
  /** Since the start, without pauses. */
  seconds: number;
  /** Steps a minute, or null without the rhythm of steps. */
  cadence: number | null;
  /** In m/s². */
  shake: number;
  /** In m/s, or null while GPS says nothing. */
  speed: number | null;
  /** Metres by air pressure. Only differences mean something. Null without that sensor. */
  height: number | null;
}

interface Profile {
  /** How often a rhythm like that of steps is found. Pedalling often has one too. */
  rhythm: number;
  /** Usual steps a minute and their spread. Null if any rhythm is as likely. */
  cadence: [usual: number, spread: number] | null;
  /** Usual shaking, and its spread as a logarithm. */
  shake: [usual: number, spread: number];
  /** Chance of a speed in m/s. */
  speed: (speed: number) => number;
  /** Faster than this is as good as impossible. */
  fastest: number;
  /** Chance that GPS says nothing. It hears little indoors, where nobody rides. */
  lost: number;
}

const bell = (value: number, usual: number, spread: number) =>
  Math.exp(-(((value - usual) / spread) ** 2) / 2) / (spread * 2.507);
/** For values that spread by factors, such as from half to double. */
const wideBell = (value: number, usual: number, spread: number) =>
  bell(Math.log(value), Math.log(usual), spread) / value;

/**
 * Steps and shaking of still, walk and run are from recordings of 60 people with a phone
 * in the pocket (MotionSense and WISDM), with more room for a phone in the hand. Shaking
 * in vehicles is from the TMD recordings. Cycling is an estimate.
 */
const PROFILES: Record<GroundKind, Profile> = {
  still: {
    rhythm: 0.02, cadence: null, shake: [0.08, 1.3], fastest: 3, lost: 0.5,
    speed: (speed) => Math.exp(-speed / 0.4) / 0.4,
  },
  walk: {
    rhythm: 0.9, cadence: [114, 14], shake: [3.2, 0.55], fastest: 4, lost: 0.3,
    speed: (speed) => bell(speed, 1.35, 0.45),
  },
  run: {
    rhythm: 0.88, cadence: [162, 14], shake: [7.5, 0.4], fastest: 9, lost: 0.3,
    speed: (speed) => bell(speed, 2.9, 0.8),
  },
  cycle: {
    rhythm: 0.4, cadence: null, shake: [1.8, 0.7], fastest: 20, lost: 0.02,
    speed: (speed) => wideBell(Math.max(speed, 0.1), 4.8, 0.45),
  },
  vehicle: {
    rhythm: 0.08, cadence: null, shake: [0.5, 0.9], fastest: Infinity, lost: 0.02,
    speed: (speed) => wideBell(Math.max(speed, 0.1), 9, 0.9),
  },
};
/** Steps range over about this many a minute. */
const ANY_CADENCE = 1 / 130;
/** Nothing is impossible, because sensors err. */
const ODD = 0.002;
const IMPOSSIBLE = 1e-5;
/** Seconds in a row are measured over nearly the same time, so each counts for less. */
const WEIGHT = 1 / 3;

/** What it costs to change. Between a bike and a car, people usually walk. */
const CHANGE: Record<GroundKind, Record<GroundKind, number>> = {
  still: { still: 0, walk: 4, run: 4, cycle: 4, vehicle: 4 },
  walk: { still: 4, walk: 0, run: 4, cycle: 5, vehicle: 5 },
  run: { still: 4, walk: 4, run: 0, cycle: 7, vehicle: 9 },
  cycle: { still: 4, walk: 5, run: 7, cycle: 0, vehicle: 10 },
  vehicle: { still: 4, walk: 5, run: 9, cycle: 10, vehicle: 0 },
};
/** After a longer gap, nobody knows what happened in between. */
export const GAP_SECONDS = 10;

function score(kind: GroundKind, { cadence, shake, speed }: Moment): number {
  const profile = PROFILES[kind];
  const rhythm =
    cadence === null
      ? 1 - profile.rhythm
      : profile.rhythm * (profile.cadence ? bell(cadence, ...profile.cadence) : ANY_CADENCE);
  const shaking = bell(Math.log(Math.max(shake, 0.01)), Math.log(profile.shake[0]), profile.shake[1]);
  let total = Math.log(rhythm + ODD * ANY_CADENCE) + Math.log(shaking + ODD);
  if (speed === null) total += Math.log(profile.lost);
  else total += Math.log(speed > profile.fastest ? IMPOSSIBLE : profile.speed(speed) + ODD);
  return total * WEIGHT;
}

export class ActivityDetector {
  private readonly times: number[] = [];
  /** For each moment, the best activity before it for each activity at it. */
  private readonly cameFrom: number[][] = [];
  private scores = GROUND_KINDS.map(() => 0);

  constructor(moments: Moment[] = []) {
    for (const moment of moments) this.add(moment);
  }

  add(moment: Moment) {
    const isLinked = moment.seconds - (this.times.at(-1) ?? -Infinity) <= GAP_SECONDS;
    const from: number[] = [];
    const next = GROUND_KINDS.map((kind, to) => {
      let best = 0;
      let bestScore = -Infinity;
      GROUND_KINDS.forEach((before, i) => {
        const value = this.scores[i] - (isLinked ? CHANGE[before][kind] : 0);
        if (value > bestScore) [best, bestScore] = [i, value];
      });
      from[to] = best;
      return bestScore + score(kind, moment);
    });
    // Only differences matter. Without this, the numbers would grow for hours.
    const top = Math.max(...next);
    this.scores = next.map((value) => value - top);
    this.times.push(moment.seconds);
    this.cameFrom.push(from);
  }

  /** The activity at each moment so far. Earlier answers can still change. */
  read(): { seconds: number; kind: GroundKind }[] {
    let state = this.scores.indexOf(Math.max(...this.scores));
    const kinds: { seconds: number; kind: GroundKind }[] = [];
    for (let i = this.times.length - 1; i >= 0; i--) {
      kinds.push({ seconds: this.times[i], kind: GROUND_KINDS[state] });
      state = this.cameFrom[i][state];
    }
    return kinds.reverse();
  }
}
