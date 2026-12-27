import { randomUUID } from 'expo-crypto';
import { useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { api } from '../api';
import type { Challenge, GoalType } from '../api/fitpulse';
import { GOALS, parseTarget, periodOfDays, progressLabel, statusLabel } from '../challenges';
import { colors } from '../theme';
import { useAction } from '../useAction';
import { Button, Card, Choices, ErrorText, Field, styles as ui } from './ui';

interface Props {
  squadId: string;
  challenges: Challenge[];
  onCreated: (challenge: Challenge) => void;
}

export function Challenges({ squadId, challenges, onCreated }: Props) {
  const [creating, setCreating] = useState(false);
  return (
    <Card>
      <Text style={ui.heading}>Challenges</Text>
      {challenges.map((challenge) => (
        <ChallengeRow key={challenge.challenge_id} challenge={challenge} />
      ))}
      {challenges.length === 0 && !creating && (
        <Text style={ui.muted}>Set a goal to reach together.</Text>
      )}
      {creating ? (
        <NewChallenge
          squadId={squadId}
          onCreated={(challenge) => {
            setCreating(false);
            onCreated(challenge);
          }}
          onCancel={() => setCreating(false)}
        />
      ) : (
        <Button kind="secondary" title="New challenge" onPress={() => setCreating(true)} />
      )}
    </Card>
  );
}

function ChallengeRow({ challenge }: { challenge: Challenge }) {
  const percent = Math.min(100, (challenge.progress / challenge.target) * 100);
  return (
    <View style={styles.challenge}>
      <View style={ui.row}>
        <Text style={[ui.text, ui.grow]}>{challenge.title}</Text>
        <Text style={ui.muted}>{statusLabel(challenge)}</Text>
      </View>
      <View style={styles.track}>
        <View style={[styles.bar, { width: `${percent}%` }]} />
      </View>
      <Text style={ui.muted}>{progressLabel(challenge)}</Text>
    </View>
  );
}

const DAYS = ['1', '7', '30'] as const;

interface NewChallengeProps {
  squadId: string;
  onCreated: (challenge: Challenge) => void;
  onCancel: () => void;
}

function NewChallenge({ squadId, onCreated, onCancel }: NewChallengeProps) {
  // The same ID on every try, so that a lost answer does not create a second challenge.
  const id = useRef(randomUUID());
  const [title, setTitle] = useState('');
  const [goal, setGoal] = useState<GoalType>('DISTANCE');
  const [targetText, setTargetText] = useState('');
  const [days, setDays] = useState<(typeof DAYS)[number]>('7');
  const { busy, error, run } = useAction();
  const target = parseTarget(targetText, goal);

  async function create(targetValue: number) {
    const challenge = {
      challenge_id: id.current,
      title: title.trim(),
      goal_type: goal,
      target: targetValue,
      ...periodOfDays(Number(days)),
    };
    await api.createChallenge(squadId, challenge);
    onCreated({ ...challenge, progress: 0, completed_at: null });
  }

  return (
    <>
      <Field label="Name" value={title} onChangeText={setTitle} maxLength={50} />
      <Choices
        options={(Object.keys(GOALS) as GoalType[]).map((value) => ({
          value,
          label: GOALS[value].label,
        }))}
        value={goal}
        onChange={setGoal}
      />
      <Field
        label={`Target (${GOALS[goal].unit})`}
        value={targetText}
        onChangeText={setTargetText}
        keyboardType="decimal-pad"
      />
      <Choices
        options={DAYS.map((value) => ({
          value,
          label: value === '1' ? 'Today' : `${value} days`,
        }))}
        value={days}
        onChange={setDays}
      />
      <ErrorText>{error}</ErrorText>
      <Button
        title="Start challenge"
        busy={busy}
        disabled={title.trim() === '' || target === null}
        onPress={() => target !== null && run(() => create(target))}
      />
      <Button kind="secondary" title="Cancel" disabled={busy} onPress={onCancel} />
    </>
  );
}

const styles = StyleSheet.create({
  challenge: { gap: 6 },
  track: { height: 8, borderRadius: 4, overflow: 'hidden', backgroundColor: colors.border },
  bar: { height: 8, backgroundColor: colors.primary },
});
