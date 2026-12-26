import * as Notifications from 'expo-notifications';

import { api } from '../api';
import { PUSH_ENABLED } from '../config';
import { PhoneRegistration } from './registration';

// The same name as defaultChannel in app.config.ts.
const CHANNEL = 'alerts';

let permission: Promise<boolean> | null = null;

// Show alerts while the app is open too.
Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: false,
    shouldSetBadge: false,
  }),
});

/** Ask at most once each time the app runs. */
async function askPermission(): Promise<boolean> {
  // Android 13 shows the question only if the app has a channel.
  await Notifications.setNotificationChannelAsync(CHANNEL, {
    name: 'Squad alerts',
    importance: Notifications.AndroidImportance.HIGH,
  });
  return (await Notifications.requestPermissionsAsync()).granted;
}

async function getToken(): Promise<string | null> {
  if (!PUSH_ENABLED) return null;
  permission ??= askPermission();
  if (!(await permission)) return null;
  return (await Notifications.getDevicePushTokenAsync()).data;
}

export const phone = new PhoneRegistration(api, getToken);
