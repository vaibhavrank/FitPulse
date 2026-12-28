import { PATH_SCRIPT } from '../src/map/path';

const { apart, between, direction, distanceAt, measure, pointAt, steady, strips, turn } = new Function(
  `${PATH_SCRIPT}; return { apart, between, direction, distanceAt, measure, pointAt, steady, strips, turn };`,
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
  const part = between(PATH, along, 50, 150);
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
