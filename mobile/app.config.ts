import { existsSync } from 'node:fs';

import type { ExpoConfig } from 'expo/config';

// The emulator reaches the computer it runs on at 10.0.2.2.
const apiUrl = process.env.EXPO_PUBLIC_API_URL ?? 'http://10.0.2.2:8000';
const scoringUrl = process.env.EXPO_PUBLIC_SCORING_URL ?? 'http://10.0.2.2:8080';

// From the Firebase console. Without it the app works, but gets no push notifications.
const googleServicesFile = process.env.GOOGLE_SERVICES_JSON ?? './google-services.json';
const pushEnabled = existsSync(googleServicesFile);

const config: ExpoConfig = {
  name: 'FitPulse',
  slug: 'fitpulse',
  version: '0.8.0',
  orientation: 'portrait',
  icon: './assets/icon.png',
  userInterfaceStyle: 'light',
  android: {
    package: 'com.vaibhavrank.fitpulse',
    // Increase for every release. Phones refuse to go back to a lower number.
    versionCode: 11,
    // To read what a fitness band recorded. DATA_TYPES in src/bands/healthConnect.ts must match.
    permissions: [
      'android.permission.health.READ_FLOORS_CLIMBED',
      'android.permission.health.READ_ELEVATION_GAINED',
      'android.permission.health.READ_STEPS',
      'android.permission.health.READ_DISTANCE',
      'android.permission.health.READ_HEART_RATE',
    ],
    ...(pushEnabled && { googleServicesFile }),
    adaptiveIcon: {
      backgroundColor: '#E6F4FE',
      foregroundImage: './assets/android-icon-foreground.png',
      backgroundImage: './assets/android-icon-background.png',
      monochromeImage: './assets/android-icon-monochrome.png',
    },
  },
  extra: { apiUrl, scoringUrl, pushEnabled },
  plugins: [
    // Recording runs as a foreground service with a visible notification, so the app
    // does not need permission to read the location at any time.
    ['expo-location', { isAndroidForegroundServiceEnabled: true }],
    'expo-sqlite',
    [
      'expo-notifications',
      { icon: './assets/android-icon-monochrome.png', color: '#0F766E', defaultChannel: 'alerts' },
    ],
    // Refresh tokens are encrypted with a key that a backup cannot carry.
    ['expo-secure-store', { configureAndroidBackup: true }],
    'react-native-health-connect',
    [
      'expo-build-properties',
      // Android blocks plain http by default. Allow it only for local servers.
      {
        android: {
          // Health Connect needs Android 8.
          minSdkVersion: 26,
          usesCleartextTraffic: [apiUrl, scoringUrl].some((url) => url.startsWith('http://')),
        },
      },
    ],
  ],
};

export default config;
