import type { MapBox } from '../api/fitpulse';
import { distanceBetween } from '../geo';
import FLOOR_COUNTS from './floorCounts.json';

// The file is one string, sorted by latitude, so that a lookup reads only a few of its 400,000
// buildings. Each one takes ten characters: latitude, longitude and number of floors.
// scripts/floor-counts.py makes it.
const RECORD = 10;
const SOUTH = 6;
const WEST = 68;
const DIGITS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

/** Metres. The street map and the counts place the same building almost exactly alike. */
const SAME_BUILDING = 3;

/** Middle of a building's outline. */
export type Middle = [longitude: number, latitude: number];

/** Number of floors that a user gave for a building. */
export interface FloorCount {
  middle: Middle;
  floors: number;
  /** Whether the server still has to get it, for other users. */
  unsent?: boolean;
}

const number = (from: number, length: number) =>
  Array.from(FLOOR_COUNTS.slice(from, from + length)).reduce(
    (total, digit) => total * 64 + DIGITS.indexOf(digit),
    0,
  );
const latitudeOf = (index: number) => SOUTH + number(index * RECORD, 4) / 1e5;

const metresApart = (a: Middle, b: Middle) => distanceBetween([...a, 0], [...b, 0]);

function closest(counts: FloorCount[], middle: Middle): FloorCount | undefined {
  return counts
    .filter((count) => metresApart(count.middle, middle) <= SAME_BUILDING)
    .sort((a, b) => metresApart(a.middle, middle) - metresApart(b.middle, middle))[0];
}

/** Floors that OpenStreetMap has on record, or null: most buildings have none. */
export function recordedFloors(middle: Middle): number | null {
  const margin = 0.00005;
  let low = 0;
  let high = FLOOR_COUNTS.length / RECORD;
  while (low < high) {
    const half = Math.floor((low + high) / 2);
    if (latitudeOf(half) < middle[1] - margin) low = half + 1;
    else high = half;
  }
  const nearby: FloorCount[] = [];
  for (let i = low; i * RECORD < FLOOR_COUNTS.length && latitudeOf(i) < middle[1] + margin; i++) {
    const longitude = WEST + number(i * RECORD + 4, 4) / 1e5;
    if (Math.abs(longitude - middle[0]) < margin) {
      nearby.push({ middle: [longitude, latitudeOf(i)], floors: number(i * RECORD + 8, 2) });
    }
  }
  return closest(nearby, middle)?.floors ?? null;
}

/** Floors that a user gave for this building, or null. */
export const givenFloors = (counts: FloorCount[], middle: Middle): number | null =>
  closest(counts, middle)?.floors ?? null;

/** The counts with this one added, in place of an earlier one for the same building. */
export const withCount = (counts: FloorCount[], added: FloorCount): FloorCount[] => [
  ...counts.filter(({ middle }) => metresApart(middle, added.middle) > SAME_BUILDING),
  added,
];

/** Area of about 2 km around a building, the same for all buildings near it. */
export function areaAround([longitude, latitude]: Middle): MapBox {
  const west = Math.floor(longitude * 100) / 100;
  const south = Math.floor(latitude * 100) / 100;
  // A little more on every side, for buildings at the edge.
  return { west: west - 0.005, south: south - 0.005, east: west + 0.015, north: south + 0.015 };
}
