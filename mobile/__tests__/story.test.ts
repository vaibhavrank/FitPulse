import type { Climb } from '../src/height/climbs';
import { climbReplay } from '../src/height/replayClock';
import { PATH_SCRIPT } from '../src/map/path';
import { describePart, partIndexAt } from '../src/map/story';

const { replayClock, replayPart, replayTime } = new Function(
  `${PATH_SCRIPT}; return { replayClock, replayPart, replayTime };`,
)();

const UP: Climb = { kind: 'stairs', points: [[300, 0], [340, 12]] };
const DOWN: Climb = { kind: 'lift', points: [[400, 0], [410, -9]] };

test('says from when to when, and how far or how high', () => {
  expect(describePart({ kind: 'walk', from: 0, to: 250, metres: 350, up: 3, down: 0 }, [])).toBe(
    '00:00 – 04:10 · 0.35 km',
  );
  expect(describePart({ kind: 'cycle', from: 60, to: 120, metres: 500, up: 21.6 }, [])).toBe(
    '01:00 – 02:00 · 0.50 km · 22 m up',
  );
  expect(describePart({ kind: 'stairs', from: 300, to: 345 }, [UP, DOWN])).toBe('05:00 – 05:45 · 4 floors up');
  expect(describePart({ kind: 'lift', from: 395, to: 410 }, [UP, DOWN])).toBe('06:35 – 06:50 · 3 floors down');
  expect(describePart({ kind: 'still', from: 0, to: 30, metres: 12 }, [])).toBe('00:00 – 00:30');
});

test('finds the part at a time', () => {
  const parts = [{ kind: 'walk', from: 2, to: 10 }, { kind: 'run', from: 12, to: 20 }] as const;
  expect([1, 2, 11, 12, 99].map((seconds) => partIndexAt([...parts], seconds))).toEqual([-1, 0, 0, 1, 1]);
});

test('a short run in a long walk is long enough to see, and the bar finds it', () => {
  const path = Array.from({ length: 401 }, (_, i) => [77, 28 + i / 1e4, i * 3]);
  const parts = [[0, 600], [600, 615], [615, 1200]];
  const clock = replayClock(path, [], parts);
  const [from, to] = [600, 615].map((time) => replayPart(path, clock, time));
  expect(to - from).toBeGreaterThan(0.07);
  expect(replayTime(path, clock, from)).toBeCloseTo(600);
  expect(replayPart(path, clock, -1)).toBe(0);
  expect(replayPart(path, clock, 9999)).toBe(1);
  // Time never goes back.
  expect(clock.every((value: number, i: number) => i === 0 || value > clock[i - 1])).toBe(true);
});

test('without a map, a long walk between climbs is cut short', () => {
  const parts = [{ from: 0, to: 300 }, { from: 300, to: 340 }, { from: 340, to: 400 }, { from: 400, to: 410 }];
  const { partAt, timeAt } = climbReplay([UP, DOWN], parts);
  // 5 s of walking, 40 s of stairs, 5 s of walking and 10 s of lift.
  expect(parts.map(({ to }) => partAt(to))).toEqual([5 / 60, 45 / 60, 50 / 60, 1]);
  expect(timeAt(partAt(300))).toBeCloseTo(300);
  expect(climbReplay([], [{ from: 0, to: 60 }]).timeAt(1)).toBe(60);
});
