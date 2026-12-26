import type { ExpoConfig } from 'expo/config';

// The emulator reaches the computer it runs on at 10.0.2.2.
const apiUrl = process.env.EXPO_PUBLIC_API_URL ?? 'http://10.0.2.2:8000';
const scoringUrl = process.env.EXPO_PUBLIC_SCORING_URL ?? 'http://10.0.2.2:8080';

const config: ExpoConfig = {
  name: 'FitPulse',
  slug: 'fitpulse',
  version: '0.1.0',
  orientation: 'portrait',
  icon: './assets/icon.png',
  userInterfaceStyle: 'light',
  android: {
    package: 'com.vaibhavrank.fitpulse',
    adaptiveIcon: {
      backgroundColor: '#E6F4FE',
      foregroundImage: './assets/android-icon-foreground.png',
      backgroundImage: './assets/android-icon-background.png',
      monochromeImage: './assets/android-icon-monochrome.png',
    },
  },
  extra: { apiUrl, scoringUrl },
  plugins: [
    // Recording runs as a foreground service with a visible notification, so the app
    // does not need permission to read the location at any time.
    ['expo-location', { isAndroidForegroundServiceEnabled: true }],
    'expo-sqlite',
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
