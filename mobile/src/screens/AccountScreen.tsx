import { useState } from 'react';
import { ScrollView, Text } from 'react-native';

import { Button, Card, ErrorText, styles } from '../components/ui';
import { signOut } from '../session';
import type { User } from '../types';
import { useAction } from '../useAction';
import { BandScreen } from './BandScreen';

export function AccountScreen({ user }: { user: User }) {
  const { busy, error, run } = useAction();
  const [showsBand, setShowsBand] = useState(false);
  if (showsBand) return <BandScreen onClose={() => setShowsBand(false)} />;
  return (
    <ScrollView contentContainerStyle={styles.screen}>
      <Text style={styles.title}>You</Text>
      <Card>
        <Text style={styles.heading}>{user.display_name}</Text>
        <Text style={styles.muted}>Signed in as {user.email}</Text>
      </Card>
      <Card>
        <Text style={styles.heading}>Fitness band</Text>
        <Text style={styles.text}>
          See the floors, steps and heart rate that your band recorded.
        </Text>
        <Button title="Open band data" onPress={() => setShowsBand(true)} />
      </Card>
      <ErrorText>{error}</ErrorText>
      <Button kind="secondary" title="Sign out" busy={busy} onPress={() => run(signOut)} />
    </ScrollView>
  );
}
