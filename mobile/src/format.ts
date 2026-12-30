export function formatDuration(totalSeconds: number): string {
  const seconds = Math.max(0, Math.floor(totalSeconds));
  const pad = (value: number) => String(value).padStart(2, '0');
  const hours = Math.floor(seconds / 3600);
  const rest = `${pad(Math.floor((seconds % 3600) / 60))}:${pad(seconds % 60)}`;
  return hours > 0 ? `${hours}:${rest}` : rest;
}

export const formatDistance = (meters: number) => `${(meters / 1000).toFixed(2)} km`;

/** "↑ 24 m ↓ 9 m", without changes too small to mean something. */
export const formatRise = (up: number, down: number) =>
  [
    ...(up >= 3 ? [`↑ ${Math.round(up)} m`] : []),
    ...(down >= 3 ? [`↓ ${Math.round(down)} m`] : []),
  ].join(' ');

export const formatFloors = (floors: number) => `${floors} ${floors === 1 ? 'floor' : 'floors'}`;

export const formatDate = (timestamp: number) =>
  new Date(timestamp).toLocaleString(undefined, {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
