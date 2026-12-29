import type { Territory } from '../src/api/fitpulse';
import { areaAround, givenFloors, recordedFloors, withCount } from '../src/map/floorCounts';
import { FLOOR_HEIGHT, floorName, likelyFloors } from '../src/map/floors';
import { territoryAt, territoryShapes } from '../src/map/territories';

/** A building in the shipped list, near Cubbon Park in Bengaluru. */
const KNOWN = [77.59687, 12.96863, 3] as const;

/** Square area of one degree with its lower left corner at a point. */
const area = (squad_id: string, x: number, y: number): Territory => ({
  territory_id: `${x},${y}`,
  squad_id,
  boundary: [[x, y], [x + 1, y], [x + 1, y + 1], [x, y + 1], [x, y]],
});

test('areas of one squad have a border around them, not between them', () => {
  const { areas, borders } = territoryShapes([area('us', 0, 0), area('us', 1, 0)], 'us');
  expect(areas).toHaveLength(2);
  expect(borders).toHaveLength(6);
  expect(borders.map(({ line }) => String(line))).not.toContain('1,0,1,1');
});

test('there is a border between two sides, and all rivals are one side', () => {
  const { borders } = territoryShapes(
    [area('us', 0, 0), area('them', 1, 0), area('others', 2, 0)],
    'us',
  );
  expect(borders.filter(({ mine }) => mine)).toHaveLength(4);
  expect(borders.filter(({ mine }) => !mine)).toHaveLength(6);
});

test('finds who holds the area at a point', () => {
  const territories = [area('us', 0, 0), area('them', 1, 0)];
  expect(territoryAt(territories, [1.5, 0.5])?.squad_id).toBe('them');
  expect(territoryAt(territories, [5, 5])).toBeUndefined();
});

test('names floors', () => {
  expect([0, 1, 2, 3, 4, 11, 12, 13, 21, 111].map(floorName)).toEqual([
    'ground floor', '1st floor', '2nd floor', '3rd floor', '4th floor', '11th floor',
    '12th floor', '13th floor', '21st floor', '111th floor',
  ]);
});

test('suggests a number of floors from the height, if the map knows it', () => {
  const building = { longitude: 0, latitude: 0, middle: [0, 0] as [number, number] };
  expect(likelyFloors({ ...building, height: 50 * FLOOR_HEIGHT })).toBe(50);
  expect(likelyFloors({ ...building, height: 5 })).toBe(5);
});

test('finds the floors on record for the building at a place, and for no other', () => {
  const [longitude, latitude, floors] = KNOWN;
  expect(recordedFloors([longitude + 0.00001, latitude])).toBe(floors);
  expect(recordedFloors([longitude + 0.0001, latitude])).toBeNull();
  expect(recordedFloors([0, 0])).toBeNull();
  expect(recordedFloors([90, 80])).toBeNull();
});

test('remembers one count for each building', () => {
  const first = withCount([], { middle: [77.5, 12.9], floors: 4 });
  const both = withCount(first, { middle: [77.6, 12.9], floors: 9 });
  const corrected = withCount(both, { middle: [77.500001, 12.9], floors: 5 });
  expect(corrected).toHaveLength(2);
  expect(givenFloors(corrected, [77.5, 12.9])).toBe(5);
  expect(givenFloors(corrected, [77.7, 12.9])).toBeNull();
});

test('asks for the same area for neighbours, with room for buildings at its edge', () => {
  const area = areaAround([77.5946, 12.9716]);
  expect(areaAround([77.5911, 12.9788])).toEqual(area);
  expect(area.west).toBeCloseTo(77.585);
  expect(area.north).toBeCloseTo(12.985);
  expect(area.east - area.west).toBeLessThan(0.05);
});
