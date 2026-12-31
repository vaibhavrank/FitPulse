import { appName, BRANDS, isSharing, OTHER_BRAND } from '../src/bands/brands';
import { readBandData } from '../src/bands/healthConnect';
import {
  climbed,
  compare,
  type Day,
  describeHeight,
  describeToday,
  describeWeek,
  formatCount,
  usual,
} from '../src/bands/insights';

const mockHealth = {
  aggregateGroupByPeriod: jest.fn(),
  aggregateGroupByDuration: jest.fn(),
  aggregateRecord: jest.fn(),
  readRecords: jest.fn(),
};
jest.mock('react-native-health-connect', () => ({
  aggregateGroupByPeriod: (request: unknown) => mockHealth.aggregateGroupByPeriod(request),
  aggregateGroupByDuration: (request: unknown) => mockHealth.aggregateGroupByDuration(request),
  aggregateRecord: (request: unknown) => mockHealth.aggregateRecord(request),
  readRecords: (type: unknown) => mockHealth.readRecords(type),
}));

/** Friday 25 to Thursday 31 December 2026. */
const week = (floors: number[]): Day[] =>
  floors.map((count, i) => ({
    date: `2026-12-${25 + i}`,
    floors: count,
    elevationMeters: 0,
    steps: 0,
    distanceMeters: 0,
  }));
const hours = (floors: Record<number, number>) =>
  Array.from({ length: 24 }, (_, hour) => floors[hour] ?? 0);

test('says how today compares, and when most of it happened', () => {
  const days = week([10, 6, 8, 11, 9, 10, 14]);
  const hourly = hours({ 7: 1, 8: 4, 9: 3, 12: 1, 17: 3, 18: 2 });
  expect(describeToday(days, hourly, 19)).toBe(
    '5 more than your usual 9. 7 floors came between 8 am and 10 am.',
  );
  expect(describeWeek(days)).toBe('Your best climbing day this week. Monday was next, with 11.');
  expect(describeHeight(days)).toEqual({
    title: 'You climbed 204 m this week',
    text: 'That is about 2.8 times the height of the Qutub Minar.',
  });
});

test('a day that is not over is not called low', () => {
  const days = week([10, 6, 8, 11, 9, 10, 3]);
  expect(describeToday(days, hours({}), 15)).toBe('6 to go to reach your usual 9.');
  expect(describeToday(days, hours({}), 22)).toBe('6 fewer than your usual 9.');
  expect(compare(3000, [7000, 7200], 15, formatCount)).toBe('4,100 to go to reach your usual');
  expect(compare(8236, [7000, 7200], 15, formatCount)).toBe('16% above your usual 7,100');
});

test('days without data do not lower the usual, and one day is not enough', () => {
  expect(usual([0, 8, 0, 10])).toBe(9);
  expect(usual([0, 0, 5])).toBeNull();
  expect(describeToday(week([0, 0, 0, 0, 0, 0, 2]), hours({ 9: 2 }), 10)).toMatch(/few days/);
  expect(describeHeight(week([0, 0, 0, 0, 0, 0, 0]))).toBeNull();
});

test('measured elevation is used only if it covers the floors', () => {
  expect(climbed({ floors: 2, elevationMeters: 80 })).toEqual({ meters: 80, isMeasured: true });
  expect(climbed({ floors: 14, elevationMeters: 10 })).toEqual({ meters: 42, isMeasured: false });
});

test('knows listed brands, and accepts any other app', () => {
  const garmin = BRANDS.find(({ name }) => name === 'Garmin')!;
  expect(appName(garmin.packageName!)).toBe('Garmin Connect');
  expect(appName('com.example.band')).toBe('com.example.band');
  expect(isSharing(garmin, ['com.example.band'])).toBe(false);
  expect(isSharing(OTHER_BRAND, ['com.example.band'])).toBe(true);
  expect(isSharing(OTHER_BRAND, ['android', garmin.packageName!])).toBe(false);
});

test('reads only what is allowed, and puts it on the right day and hour', async () => {
  const now = new Date(2026, 11, 31, 16, 0);
  const nine = new Date(2026, 11, 31, 9, 0).toISOString();
  mockHealth.aggregateGroupByPeriod.mockResolvedValue([
    { startTime: '2026-12-30T00:00', result: { FLOORS_CLIMBED_TOTAL: 10 } },
    { startTime: '2026-12-31T00:00', result: { FLOORS_CLIMBED_TOTAL: 4 } },
  ]);
  mockHealth.aggregateGroupByDuration.mockResolvedValue([
    { startTime: nine, result: { FLOORS_CLIMBED_TOTAL: 4 } },
  ]);
  mockHealth.readRecords.mockResolvedValue({
    records: [{ metadata: { dataOrigin: 'com.example.band', lastModifiedTime: nine } }],
  });

  const data = await readBandData(['FloorsClimbed'], now);
  expect(data.days.map(({ floors }) => floors)).toEqual([0, 0, 0, 0, 0, 10, 4]);
  expect(data.days[0].date).toBe('2026-12-25');
  expect(data.hourlyFloors[9]).toBe(4);
  expect(data.heartRate).toBeNull();
  expect(data.sources).toEqual([
    { packageName: 'com.example.band', types: ['FloorsClimbed'], updatedAt: Date.parse(nine) },
  ]);
  expect(mockHealth.aggregateGroupByPeriod).toHaveBeenCalledTimes(1);
  expect(mockHealth.aggregateRecord).not.toHaveBeenCalled();
});
