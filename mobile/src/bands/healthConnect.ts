import {
  aggregateGroupByDuration,
  aggregateGroupByPeriod,
  aggregateRecord,
  getGrantedPermissions,
  getSdkStatus,
  initialize,
  readRecords,
  requestPermission,
  SdkAvailabilityStatus,
} from 'react-native-health-connect';

import { dateKey, type Day } from './insights';

/** The permissions in app.config.ts must match. FitPulse never writes to Health Connect. */
export const DATA_TYPES = [
  'FloorsClimbed',
  'ElevationGained',
  'Steps',
  'Distance',
  'HeartRate',
] as const;
export type DataType = (typeof DATA_TYPES)[number];

export type Availability = 'ready' | 'needsInstall' | 'unsupported';

/** An app that shares data, such as the one that comes with a band. */
export interface Source {
  packageName: string;
  types: DataType[];
  updatedAt: number;
}

export interface BandData {
  /** The last seven days, ending today. */
  days: Day[];
  /** Floors in each hour of today. */
  hourlyFloors: number[];
  heartRate: { average: number; min: number; max: number } | null;
  sources: Source[];
}

export async function connect(): Promise<Availability> {
  const status = await getSdkStatus();
  if (status === SdkAvailabilityStatus.SDK_UNAVAILABLE_PROVIDER_UPDATE_REQUIRED) return 'needsInstall';
  if (status !== SdkAvailabilityStatus.SDK_AVAILABLE) return 'unsupported';
  return (await initialize()) ? 'ready' : 'unsupported';
}

export async function allowedTypes(): Promise<DataType[]> {
  const granted = await getGrantedPermissions();
  return DATA_TYPES.filter((type) =>
    granted.some(({ accessType, recordType }) => accessType === 'read' && recordType === type),
  );
}

/** The user can allow only some of the types. */
export async function askToRead(): Promise<void> {
  await requestPermission(DATA_TYPES.map((recordType) => ({ accessType: 'read', recordType })));
}

export async function readBandData(allowed: DataType[], now = new Date()): Promise<BandData> {
  const daysAgo = (days: number) => new Date(now.getFullYear(), now.getMonth(), now.getDate() - days);
  const since = (start: Date) => ({
    operator: 'between' as const,
    startTime: start.toISOString(),
    endTime: now.toISOString(),
  });
  const week = since(daysAgo(6));
  const daily = { timeRangeFilter: week, timeRangeSlicer: { period: 'DAYS' as const, length: 1 } };
  const can = (type: DataType) => allowed.includes(type);

  const days = [6, 5, 4, 3, 2, 1, 0].map(
    (ago): Day => ({
      date: dateKey(daysAgo(ago)),
      floors: 0,
      elevationMeters: 0,
      steps: 0,
      distanceMeters: 0,
    }),
  );
  // Groups by day start at a local time without a zone, such as 2026-12-31T00:00.
  const update = (startTime: string, values: Partial<Day>) => {
    const day = days.find(({ date }) => startTime.startsWith(date));
    if (day) Object.assign(day, values);
  };

  // Totals come from Health Connect, which counts steps only once if a phone and a band share them.
  const hourlyFloors = new Array<number>(24).fill(0);
  if (can('FloorsClimbed')) {
    for (const { startTime, result } of await aggregateGroupByPeriod({
      recordType: 'FloorsClimbed',
      ...daily,
    })) {
      update(startTime, { floors: result.FLOORS_CLIMBED_TOTAL ?? 0 });
    }
    for (const { startTime, result } of await aggregateGroupByDuration({
      recordType: 'FloorsClimbed',
      timeRangeFilter: since(daysAgo(0)),
      timeRangeSlicer: { duration: 'HOURS', length: 1 },
    })) {
      hourlyFloors[new Date(startTime).getHours()] += result.FLOORS_CLIMBED_TOTAL ?? 0;
    }
  }
  if (can('ElevationGained')) {
    for (const { startTime, result } of await aggregateGroupByPeriod({
      recordType: 'ElevationGained',
      ...daily,
    })) {
      update(startTime, { elevationMeters: result.ELEVATION_GAINED_TOTAL?.inMeters ?? 0 });
    }
  }
  if (can('Steps')) {
    for (const { startTime, result } of await aggregateGroupByPeriod({
      recordType: 'Steps',
      ...daily,
    })) {
      update(startTime, { steps: result.COUNT_TOTAL ?? 0 });
    }
  }
  if (can('Distance')) {
    for (const { startTime, result } of await aggregateGroupByPeriod({
      recordType: 'Distance',
      ...daily,
    })) {
      update(startTime, { distanceMeters: result.DISTANCE?.inMeters ?? 0 });
    }
  }

  let heartRate: BandData['heartRate'] = null;
  if (can('HeartRate')) {
    const today = await aggregateRecord({
      recordType: 'HeartRate',
      timeRangeFilter: since(daysAgo(0)),
    });
    if (today.MEASUREMENTS_COUNT > 0) {
      heartRate = { average: Math.round(today.BPM_AVG), min: today.BPM_MIN, max: today.BPM_MAX };
    }
  }
  return { days, hourlyFloors, heartRate, sources: await findSources(allowed, week) };
}

/** Finds every app that shared something this week, also of brands FitPulse does not know. */
async function findSources(
  allowed: DataType[],
  timeRangeFilter: { operator: 'between'; startTime: string; endTime: string },
): Promise<Source[]> {
  const sources = new Map<string, Source>();
  for (const type of allowed) {
    const { records } = await readRecords(type, {
      timeRangeFilter,
      ascendingOrder: false,
      pageSize: 500,
    });
    for (const { metadata } of records) {
      const packageName = metadata?.dataOrigin;
      if (!packageName) continue;
      const source = sources.get(packageName) ?? { packageName, types: [], updatedAt: 0 };
      if (!source.types.includes(type)) source.types.push(type);
      if (metadata.lastModifiedTime) {
        source.updatedAt = Math.max(source.updatedAt, Date.parse(metadata.lastModifiedTime));
      }
      sources.set(packageName, source);
    }
  }
  return [...sources.values()];
}
