export interface Brand {
  /** As people say it, such as "Amazfit". */
  name: string;
  /** The app that comes with the band. */
  app: string;
  packageName: string | null;
  /** How to turn on Health Connect in that app. */
  steps: string;
}

/** Bands known by name. Any other app that shares to Health Connect works too. */
export const BRANDS: Brand[] = [
  {
    name: 'Fitbit or Pixel Watch',
    app: 'Google Health',
    packageName: 'com.fitbit.FitbitMobile',
    steps: 'Tap Connections, then Partner apps, then Set up under "Sync your favorite health apps".',
  },
  {
    name: 'Galaxy Watch',
    app: 'Samsung Health',
    packageName: 'com.sec.android.app.shealth',
    steps: 'Open Settings, Health Connect, App permissions, Samsung Health, and allow each type.',
  },
  {
    name: 'Garmin',
    app: 'Garmin Connect',
    packageName: 'com.garmin.android.apps.connectmobile',
    steps: 'Open Settings, then Connected Partners, then Health Connect.',
  },
  {
    name: 'Amazfit',
    app: 'Zepp',
    packageName: 'com.huami.watch.hmwatchmanager',
    steps: 'Open your profile, then 3rd Party Account Linking, then Health Connect.',
  },
  {
    name: 'Oura',
    app: 'Oura',
    packageName: 'com.ouraring.oura',
    steps: 'Open Settings, then tap Health Connect under Data Sharing.',
  },
  {
    name: 'WHOOP',
    app: 'WHOOP',
    packageName: 'com.whoop.android',
    steps: 'Tap More, then Integrations, then Health Connect.',
  },
  {
    name: 'Withings',
    app: 'Withings',
    packageName: 'com.withings.wiscale2',
    steps: 'Look for Health Connect in its settings.',
  },
];

export const OTHER_BRAND: Brand = {
  name: 'your band',
  app: "your band's app",
  packageName: null,
  steps:
    'Look for Health Connect in its settings, often under Connected apps, Data sharing or Third-party access.',
};

/** Steps counted by the phone itself are stored under this name. */
const PHONE = 'android';

export const appName = (packageName: string) =>
  packageName === PHONE
    ? 'This phone'
    : (BRANDS.find((brand) => brand.packageName === packageName)?.app ?? packageName);

/** Whether data from this brand has arrived. For an unlisted one, any unlisted app will do. */
export const isSharing = (brand: Brand, packageNames: string[]) =>
  packageNames.some((name) =>
    brand.packageName
      ? name === brand.packageName
      : name !== PHONE && !BRANDS.some(({ packageName }) => packageName === name),
  );
