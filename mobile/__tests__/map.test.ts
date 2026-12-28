import type { Territory } from '../src/api/fitpulse';
import { FLOOR_HEIGHT, floorChoices, floorName } from '../src/map/floors';
import { territoryAt, territoryShapes } from '../src/map/territories';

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

test('offers every floor of a tall building, and enough for one of unknown height', () => {
  const building = { longitude: 0, latitude: 0 };
  expect(floorChoices({ ...building, height: 50 * FLOOR_HEIGHT }).at(-1)).toBe(49);
  expect(floorChoices({ ...building, height: 5 }).at(-1)).toBe(30);
});
