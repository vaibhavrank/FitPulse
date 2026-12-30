import * as Network from 'expo-network';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  AppState,
  KeyboardAvoidingView,
  StyleSheet,
  Text,
} from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { Provider } from 'react-redux';

import { servers } from './src/api';
import { type Tab, TabBar } from './src/components/TabBar';
import { styles as ui } from './src/components/ui';
import { phone } from './src/push';
import { sensing } from './src/recording/sensing';
import { AccountScreen } from './src/screens/AccountScreen';
import { HistoryScreen } from './src/screens/HistoryScreen';
import { MapScreen } from './src/screens/MapScreen';
import { RecordScreen } from './src/screens/RecordScreen';
import { SignInScreen } from './src/screens/SignInScreen';
import { SquadScreen } from './src/screens/SquadScreen';
import { restoreHistory, syncNow } from './src/services';
import { restoreSession } from './src/session';
import { store, useAppSelector } from './src/store';
import { colors } from './src/theme';
import type { User } from './src/types';
import { useSquads } from './src/useSquads';

const RETRY_INTERVAL_MS = 60_000;

export default function App() {
  useEffect(() => void restoreSession(), []);
  return (
    <Provider store={store}>
      <SafeAreaProvider>
        <SafeAreaView style={styles.app}>
          <StatusBar style="dark" />
          <StartingNotice />
          <Root />
        </SafeAreaView>
      </SafeAreaProvider>
    </Provider>
  );
}

/** Wake the servers when the app opens, and explain the wait if they were stopped. */
function StartingNotice() {
  const [starting, setStarting] = useState(false);
  useEffect(() => {
    servers.onStarting = setStarting;
    void servers.wake();
    const appState = AppState.addEventListener('change', (state) => {
      if (state === 'active') void servers.wake();
    });
    return () => appState.remove();
  }, []);
  if (!starting) return null;
  return (
    <Text accessibilityRole="alert" style={styles.notice}>
      Starting the FitPulse server. This can take a minute or two.
    </Text>
  );
}

function Root() {
  const { isReady, user } = useAppSelector((state) => state.auth);
  if (!isReady) return <ActivityIndicator style={ui.grow} color={colors.primary} />;
  return user ? <Home key={user.id} user={user} /> : <SignInScreen />;
}

function Home({ user }: { user: User }) {
  const [tab, setTab] = useState<Tab>('Record');
  const squads = useSquads(user.id);
  useAutomaticSync();
  // Goes on with a workout that was in progress when Android closed the app.
  useEffect(() => sensing.update(), []);
  usePushNotifications(user.id);

  return (
    <>
      {/* Keeps the keyboard from covering the buttons under a field. */}
      <KeyboardAvoidingView style={ui.grow} behavior="padding">
        {tab === 'Record' && (
          <RecordScreen
            userId={user.id}
            squads={squads}
            onFinished={() => setTab('History')}
            onNeedsSquad={() => setTab('Squad')}
          />
        )}
        {tab === 'Map' && <MapScreen userId={user.id} squad={squads.selected} />}
        {tab === 'Squad' && <SquadScreen userId={user.id} squads={squads} />}
        {tab === 'History' && <HistoryScreen user={user} />}
        {tab === 'You' && <AccountScreen user={user} />}
      </KeyboardAvoidingView>
      <TabBar tab={tab} onChange={setTab} />
    </>
  );
}

/**
 * Send waiting workouts at start, on reconnecting, on reopening, and every minute.
 * At the same times, try to load earlier workouts until that has worked once.
 */
function useAutomaticSync() {
  useEffect(() => {
    const update = () => {
      void syncNow();
      void restoreHistory();
    };
    update();
    const network = Network.addNetworkStateListener(({ isConnected }) => {
      if (isConnected) update();
    });
    const appState = AppState.addEventListener('change', (state) => {
      if (state === 'active') update();
    });
    const timer = setInterval(update, RETRY_INTERVAL_MS);
    return () => {
      network.remove();
      appState.remove();
      clearInterval(timer);
    };
  }, []);
}

/** Ask for permission, then register this phone for alerts. Tries again on reconnecting. */
function usePushNotifications(userId: string) {
  useEffect(() => {
    void phone.register(userId);
    const network = Network.addNetworkStateListener(({ isConnected }) => {
      if (isConnected) void phone.register(userId);
    });
    return () => network.remove();
  }, [userId]);
}

const styles = StyleSheet.create({
  app: { flex: 1, backgroundColor: colors.background },
  notice: { padding: 12, textAlign: 'center', color: '#fff', backgroundColor: colors.primary },
});
