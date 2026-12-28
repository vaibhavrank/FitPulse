import { ScrollView, Text } from 'react-native';

import { Button, Card, ErrorText, styles } from '../components/ui';
import { signOut } from '../session';
import type { User } from '../types';
import { useAction } from '../useAction';

export function AccountScreen({ user }: { user: User }) {
  const { busy, error, run } = useAction();
  return (
    <ScrollView contentContainerStyle={styles.screen}>
      <Text style={styles.title}>You</Text>
      <Card>
        <Text style={styles.heading}>{user.display_name}</Text>
        <Text style={styles.muted}>Signed in as {user.email}</Text>
      </Card>
      <ErrorText>{error}</ErrorText>
      <Button kind="secondary" title="Sign out" busy={busy} onPress={() => run(signOut)} />
    </ScrollView>
  );
}
