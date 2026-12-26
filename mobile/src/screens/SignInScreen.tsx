import { useState } from 'react';
import { KeyboardAvoidingView, ScrollView, Text } from 'react-native';

import { Button, ErrorText, Field, styles } from '../components/ui';
import { signIn, signUp } from '../session';
import { useAction } from '../useAction';

const MIN_PASSWORD_LENGTH = 8;

export function SignInScreen() {
  const [isNew, setIsNew] = useState(false);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const { busy, error, run } = useAction();

  const complete =
    email.trim() !== '' &&
    (isNew ? name.trim() !== '' && password.length >= MIN_PASSWORD_LENGTH : password !== '');

  return (
    <KeyboardAvoidingView style={styles.grow} behavior="padding">
      <ScrollView contentContainerStyle={styles.screen} keyboardShouldPersistTaps="handled">
        <Text style={styles.title}>FitPulse</Text>
        <Text style={styles.muted}>Record workouts and earn XP with your squad.</Text>
        {isNew && (
          <Field
            label="Name"
            value={name}
            onChangeText={setName}
            maxLength={50}
            autoComplete="name"
          />
        )}
        <Field
          label="Email"
          value={email}
          onChangeText={setEmail}
          autoCapitalize="none"
          autoComplete="email"
          keyboardType="email-address"
        />
        <Field
          label={isNew ? `Password (at least ${MIN_PASSWORD_LENGTH} characters)` : 'Password'}
          value={password}
          onChangeText={setPassword}
          maxLength={128}
          secureTextEntry
          autoCapitalize="none"
          autoComplete={isNew ? 'new-password' : 'current-password'}
        />
        <ErrorText>{error}</ErrorText>
        <Button
          title={isNew ? 'Create account' : 'Sign in'}
          busy={busy}
          disabled={!complete}
          onPress={() =>
            run(() =>
              isNew ? signUp(email.trim(), password, name.trim()) : signIn(email.trim(), password),
            )
          }
        />
        <Button
          kind="secondary"
          title={isNew ? 'I already have an account' : 'Create a new account'}
          disabled={busy}
          onPress={() => setIsNew(!isNew)}
        />
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
