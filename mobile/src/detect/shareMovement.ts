import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';

import { workouts } from '../db';
import type { Workout } from '../db/workouts';

/**
 * Offers a file with what the phone noticed during a workout, to improve the detection.
 * It has no place in it: only steps, shaking, speed and changes of height.
 */
export async function shareMovement(workout: Workout) {
  const { event_id, activity_type } = workout;
  const file = new File(Paths.cache, `fitpulse-movement-${event_id.slice(0, 8)}.json`);
  file.create({ overwrite: true });
  file.write(
    JSON.stringify({
      version: 2,
      chosen: activity_type,
      parts: workouts.parts(event_id),
      climbs: workouts.climbs(event_id),
      columns: ['seconds', 'cadence', 'shake', 'speed', 'height'],
      moments: workouts
        .moments(event_id)
        .map(({ seconds, cadence, shake, speed, height }) => [seconds, cadence, shake, speed, height]),
    }),
  );
  await Sharing.shareAsync(file.uri, { mimeType: 'application/json', dialogTitle: 'Share movement data' });
}
