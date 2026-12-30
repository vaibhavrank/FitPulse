import { NativeModule, requireOptionalNativeModule } from 'expo';

export interface HeightReading {
  /** Air pressure in hPa. */
  pressure: number;
  /** How much the phone shook in the last second, in m/s². Null if it cannot tell. */
  motion: number | null;
  /** Milliseconds, like Date.now(). */
  time: number;
}

export interface SensorReading extends Omit<HeightReading, 'pressure'> {
  /** Null on a phone without a pressure sensor. */
  pressure: number | null;
  /**
   * Movement since the last reading: a time in milliseconds, then the acceleration in m/s²,
   * then the next time. These times are only good for comparing with each other.
   */
  samples: number[];
}

declare class HeightSensorModule extends NativeModule<{ reading: (reading: SensorReading) => void }> {
  /** Whether the phone has a pressure sensor. */
  isAvailable(): boolean;
}

/** Null where the app was built without it, such as in a browser. */
export const HeightSensor = requireOptionalNativeModule<HeightSensorModule>('HeightSensor');
