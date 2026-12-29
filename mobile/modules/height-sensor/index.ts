import { NativeModule, requireOptionalNativeModule } from 'expo';

export interface HeightReading {
  /** Air pressure in hPa. */
  pressure: number;
  /** How much the phone shook in the last second, in m/s². Null if it cannot tell. */
  motion: number | null;
  /** Milliseconds, like Date.now(). */
  time: number;
}

declare class HeightSensorModule extends NativeModule<{ reading: (reading: HeightReading) => void }> {
  isAvailable(): boolean;
}

/** Null where the app was built without it, such as in a browser. */
export const HeightSensor = requireOptionalNativeModule<HeightSensorModule>('HeightSensor');
