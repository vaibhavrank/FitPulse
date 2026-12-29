import { PATH_SCRIPT } from '../src/map/path';

const { apart, between, direction, distanceAt, measure, pointAt, steady, strips, turn, replayClock, replayTime } = new Function(
  `${PATH_SCRIPT}; return { apart, between, direction, distanceAt, measure, pointAt, steady, strips, turn, replayClock, replayTime };`,
)();

/** About 111 m to the north in 10 s, then as far again in 30 s. */
const PATH = [[77, 0, 0], [77, 0.001, 10], [77, 0.002, 40]];
const along = measure(PATH);

test('finds where the arrow is at a time between two GPS points', () => {
  expect(along[2]).toBeCloseTo(222.64);
  expect(distanceAt(PATH, along, 25)).toBeCloseTo(166.98);
  expect(pointAt(PATH, along, distanceAt(PATH, along, 25))[1]).toBeCloseTo(0.0015);
  expect(distanceAt(PATH, along, 99)).toBeCloseTo(222.64);
  expect(distanceAt([[77, 0, 0]], [0], 5)).toBe(0);
});

test('cuts a part out of the path, with the bends inside it', () => {
  const [part, ...others] = between(PATH, along, 50, 150);
  expect(others).toHaveLength(0);
  expect(part).toHaveLength(3);
  expect(apart(part[0], part[2])).toBeCloseTo(100);
});

test('evens out a point that is off to the side, but keeps times and both ends', () => {
  const path = [[77, 0, 0], [77.0001, 0.001, 9], [77, 0.002, 12]];
  const even = steady(path);
  expect(even[1][0]).toBeCloseTo(77.00005, 6);
  expect(even[1][2]).toBe(9);
  expect([even[0], even[2]]).toEqual([path[0], path[2]]);
});

test('turns the short way round', () => {
  expect(direction([77, 0], [77.001, 0])).toBeCloseTo(90);
  expect(turn(350, 10)).toBe(20);
  expect(turn(10, 350)).toBe(-20);
  expect(turn(-170, 170)).toBe(-20);
});

test('makes strips of the right width and skips points in the same place', () => {
  const [strip, ...others] = strips([[77, 0], [77, 0], [77, 0.001]], 3);
  expect(others).toHaveLength(0);
  expect(apart(strip.ring[1], strip.ring[2])).toBeCloseTo(3);
  expect(strip.ring).toHaveLength(5);
});

test('the way covered during a pause is neither drawn nor counted', () => {
  // Paused at the second point, and resumed about 111 m to the east.
  const path = [[77, 0, 0], [77, 0.001, 10], [77.001, 0.001, 12, 1], [77.001, 0.002, 22]];
  const distances = measure(path);
  expect(distances[3]).toBeCloseTo(222.64);
  expect(between(path, distances, 0, distances[3])).toEqual([
    [[77, 0], [77, 0.001]],
    [[77.001, 0.001], [77.001, 0.002]],
  ]);
  // Up to the pause, it ends where the user paused.
  expect(between(path, distances, 0, distances[1])).toEqual([[[77, 0], [77, 0.001]]]);
  expect(steady(path)).toEqual(path);
});

test('a replay covers the whole workout but cuts long stops short', () => {
  // Three seconds between points, except for a stop of ten minutes.
  const times = [0, 3, 6, 9, 609, 612, 615];
  const path = times.map((seconds, i) => [77, i / 1000, seconds]);
  const clock = replayClock(path);
  expect(clock.at(-1)).toBe(15 + 12);
  expect(replayTime(path, clock, 0)).toBe(0);
  expect(replayTime(path, clock, 1)).toBe(615);
  expect(replayTime(path, clock, 15 / 27)).toBeCloseTo(309);
});
