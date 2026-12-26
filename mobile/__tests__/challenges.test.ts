import type { Challenge } from '../src/api/fitpulse';
import { parseTarget, periodOfDays, progressLabel, statusLabel } from '../src/challenges';

const challenge = (changes: Partial<Challenge>): Challenge => ({
  challenge_id: 'a',
  title: 'Week',
  goal_type: 'DISTANCE',
  target: 100_000,
  progress: 0,
  starts_at: '2026-12-20T00:00:00Z',
  ends_at: '2026-12-27T00:00:00Z',
  completed_at: null,
  ...changes,
});

test('targets are read in the unit shown', () => {
  expect(parseTarget('12,5', 'DISTANCE')).toBe(12_500);
  expect(parseTarget('500', 'XP')).toBe(500);
  for (const text of ['', '0', '-3', 'abc', '1e999']) expect(parseTarget(text, 'XP')).toBeNull();
  expect(parseTarget('2.5', 'ACTIVITIES')).toBeNull();
});

test('a period covers whole days from the start of today', () => {
  const { starts_at, ends_at } = periodOfDays(7, new Date(2026, 11, 20, 15, 30));
  expect(new Date(starts_at)).toEqual(new Date(2026, 11, 20));
  expect(new Date(ends_at)).toEqual(new Date(2026, 11, 27));
});

test('progress is never rounded up to the target', () => {
  expect(progressLabel(challenge({ progress: 99_990 }))).toBe('99.9 of 100 km');
});

test('status', () => {
  const at = (time: string) => Date.parse(time);
  expect(statusLabel(challenge({}), at('2026-12-19T00:00:00Z'))).toBe('Not started');
  expect(statusLabel(challenge({}), at('2026-12-20T12:00:00Z'))).toBe('7 days left');
  expect(statusLabel(challenge({}), at('2026-12-26T12:00:00Z'))).toBe('Last day');
  expect(statusLabel(challenge({}), at('2026-12-27T00:00:00Z'))).toBe('Ended');
  const done = challenge({ completed_at: '2026-12-22T00:00:00Z' });
  expect(statusLabel(done, at('2026-12-28T00:00:00Z'))).toBe('Completed');
});
