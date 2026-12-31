import { Linking, Text, View } from 'react-native';

import { Button, Card, ErrorText, styles } from '../components/ui';
import { useAction } from '../useAction';
import { appName, type Brand, BRANDS, isSharing, OTHER_BRAND } from './brands';
import { DATA_TYPES, type DataType } from './healthConnect';
import type { Band } from './useBand';

const HEALTH_CONNECT = 'com.google.android.apps.healthdata';

const TYPE_LABELS: Record<DataType, string> = {
  FloorsClimbed: 'floors',
  ElevationGained: 'elevation',
  Steps: 'steps',
  Distance: 'distance',
  HeartRate: 'heart rate',
};
const list = (types: readonly DataType[]) => types.map((type) => TYPE_LABELS[type]).join(', ');

/** What is shared now, and the brands that can be added. */
export function Brands({ band, onPick }: { band: Band; onPick: (brand: Brand) => void }) {
  const sources = band.data?.sources ?? [];
  const names = sources.map(({ packageName }) => packageName);
  return (
    <>
      {sources.length > 0 && (
        <Card>
          <Text style={styles.heading}>Sharing now</Text>
          {sources.map(({ packageName, types }) => (
            <View key={packageName}>
              <Text style={styles.text}>{appName(packageName)}</Text>
              <Text style={styles.muted}>Shares {list(types)}</Text>
              {band.allowed.includes('FloorsClimbed') && !types.includes('FloorsClimbed') && (
                <Text style={styles.muted}>No floors received from this app</Text>
              )}
            </View>
          ))}
        </Card>
      )}
      <Card>
        <Text style={styles.heading}>{sources.length > 0 ? 'Add another' : 'Choose your band'}</Text>
        {BRANDS.filter((brand) => !isSharing(brand, names)).map((brand) => (
          <BrandRow
            key={brand.name}
            name={brand.name}
            note={`${brand.app} app`}
            label={`Connect ${brand.name}`}
            onPress={() => onPick(brand)}
          />
        ))}
        <BrandRow
          name="Another brand"
          note="Works if its app shares to Health Connect"
          label="Connect another brand"
          onPress={() => onPick(OTHER_BRAND)}
        />
      </Card>
      <Text style={styles.muted}>
        FitPulse only reads this data and shows it here. It stays on this phone: it is not sent to
        the FitPulse server or your squad, and earns no XP.
      </Text>
    </>
  );
}

interface BrandRowProps {
  name: string;
  note: string;
  label: string;
  onPress: () => void;
}

const BrandRow = ({ name, note, label, onPress }: BrandRowProps) => (
  <View style={styles.row}>
    <View style={styles.grow}>
      <Text style={styles.text}>{name}</Text>
      <Text style={styles.muted}>{note}</Text>
    </View>
    <Button kind="secondary" title="Connect" label={label} onPress={onPress} />
  </View>
);

/** Health Connect is part of Android 14 and later, and an app before that. */
export function InstallHealthConnect() {
  return (
    <Card>
      <Text style={styles.heading}>Install or update Health Connect</Text>
      <Text style={styles.text}>
        This free app from Google lets the app of your band share data with FitPulse.
      </Text>
      <StoreButton packageName={HEALTH_CONNECT} />
    </Card>
  );
}

/** The steps for one brand. */
export function BandSetup({ brand, band }: { brand: Brand; band: Band }) {
  const { allowed, data, isLoading } = band;
  const names = data?.sources.map(({ packageName }) => packageName) ?? [];
  const isAllowed = allowed.length > 0;
  return (
    <>
      <Card>
        <Text style={styles.heading}>1. Turn on sharing in {brand.app}</Text>
        <Text style={styles.text}>{brand.steps}</Text>
        {brand.packageName && <StoreButton packageName={brand.packageName} />}
      </Card>
      <Card>
        <Text style={styles.heading}>2. Let FitPulse read your data</Text>
        <Text style={styles.text}>
          {isAllowed
            ? `FitPulse can read ${list(allowed)}.`
            : `Allow ${list(DATA_TYPES)}, or only some of them.`}
        </Text>
        {allowed.length < DATA_TYPES.length && (
          <Button
            kind={isAllowed ? 'secondary' : 'primary'}
            title={isAllowed ? 'Allow more' : 'Choose what to allow'}
            onPress={() => void band.allow()}
          />
        )}
      </Card>
      <Card>
        <Text style={styles.heading}>3. Sync your band</Text>
        <Text style={styles.text}>
          {isSharing(brand, names)
            ? 'Your data has arrived.'
            : `Open ${brand.app} and let it sync. Nothing has arrived from it yet.`}
        </Text>
        <Button
          kind="secondary"
          title="Check again"
          busy={isLoading}
          onPress={() => void band.refresh()}
        />
      </Card>
    </>
  );
}

function StoreButton({ packageName }: { packageName: string }) {
  const { error, run } = useAction();
  const open = async () => {
    await Linking.openURL(`https://play.google.com/store/apps/details?id=${packageName}`);
  };
  return (
    <>
      <Button kind="secondary" title="Open in Play Store" onPress={() => void run(open)} />
      <ErrorText>{error}</ErrorText>
    </>
  );
}
