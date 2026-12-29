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
  version: '0.5.1',
  orientation: 'portrait',
  icon: './assets/icon.png',
  userInterfaceStyle: 'light',
  android: {
    package: 'com.vaibhavrank.fitpulse',
    // Increase for every release. Phones refuse to go back to a lower number.
    versionCode: 8,
    // expo-sensors asks for this to count steps, which the app does not do.
    blockedPermissions: ['android.permission.ACTIVITY_RECOGNITION'],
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
    [
      'expo-build-properties',
      // Android blocks plain http by default. Allow it only for local servers.
      {
        android: {
          usesCleartextTraffic: [apiUrl, scoringUrl].some((url) => url.startsWith('http://')),
        },
      },
    ],
  ],
};

export default config;
