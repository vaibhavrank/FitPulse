import { useCallback, useEffect, useState } from 'react';
import { RefreshControl, ScrollView, Share, Text, View } from 'react-native';

import { api } from '../api';
import type { Challenge, Leaderboard } from '../api/fitpulse';
import { Challenges } from '../components/Challenges';
import { Button, Card, Choices, ErrorText, Field, Stat, styles } from '../components/ui';
import { useAppSelector } from '../store';
import type { Squad } from '../types';
import { useAction } from '../useAction';
import type { Squads } from '../useSquads';

export function SquadScreen({ userId, squads }: { userId: string; squads: Squads }) {
  const { selected, select, reload } = squads;
  const [adding, setAdding] = useState(false);

  if (!selected || adding) {
    return (
      <AddSquad
        onAdded={async (squad) => {
          await reload();
          select(squad.id);
          setAdding(false);
        }}
        onCancel={selected ? () => setAdding(false) : undefined}
      />
    );
  }
  return (
    <SquadDetails
      key={selected.id}
      userId={userId}
      squad={selected}
      header={
        <>
          <Choices
            options={squads.squads.map(({ id, name }) => ({ value: id, label: name }))}
            value={selected.id}
            onChange={select}
          />
          <Button kind="secondary" title="Add another squad" onPress={() => setAdding(true)} />
        </>
      }
    />
  );
}

interface SquadDetailsProps {
  userId: string;
  squad: Squad;
  header: React.ReactNode;
}

function SquadDetails({ userId, squad, header }: SquadDetailsProps) {
  const [board, setBoard] = useState<Leaderboard | null>(null);
  const [names, setNames] = useState(new Map<string, string>());
  const [challenges, setChallenges] = useState<Challenge[]>([]);
  const [loaded, setLoaded] = useState(false);
  const { busy, error, run } = useAction();
  const revision = useAppSelector((state) => state.sync.revision);

  const load = useCallback(
    () =>
      run(async () => {
        const [latest, members, goals] = await Promise.all([
          api.leaderboard(squad.id),
          api.memberNames(squad.id),
          api.challenges(squad.id),
        ]);
        setBoard(latest);
        setNames(members);
        setChallenges(goals);
        setLoaded(true);
      }),
    // `run` only sets state, so it does not need to trigger a reload.
    [squad.id],
  );

  useEffect(() => {
    void load();
  }, [load, revision]);

  const ranked = board?.members ?? [];
  const rankedIds = new Set(ranked.map((member) => member.user_id));
  const waiting = [...names].filter(([id]) => !rankedIds.has(id));
  const label = (id: string) => (names.get(id) ?? 'Former member') + (id === userId ? ' (you)' : '');

  return (
    <ScrollView
      keyboardShouldPersistTaps="handled"
      contentContainerStyle={styles.screen}
      refreshControl={<RefreshControl refreshing={busy} onRefresh={load} />}
    >
      {header}
      <Card>
        <Text style={styles.title}>{squad.name}</Text>
        <View style={styles.row}>
          <Stat label="Squad XP" value={String(board?.total_xp ?? 0)} />
          <Stat label="Workouts" value={String(board?.total_activities ?? 0)} />
        </View>
        <View style={styles.row}>
          <Stat label="Day streak" value={String(board?.current_streak_days ?? 0)} />
          <Stat label="Territories" value={String(board?.territories_controlled ?? 0)} />
        </View>
      </Card>
      <ErrorText>{error}</ErrorText>
      {loaded && (
        <Challenges
          squadId={squad.id}
          challenges={challenges}
          // Shown at once; the server needs a moment before it lists a new challenge.
          onCreated={(challenge) => setChallenges([challenge, ...challenges])}
        />
      )}
      {loaded && (
        <Card>
          <Text style={styles.heading}>Leaderboard</Text>
          {ranked.map((member) => (
            <View key={member.user_id} style={styles.row}>
              <Text style={[styles.text, styles.grow]}>
                {member.rank}. {label(member.user_id)}
              </Text>
              <Text style={styles.text}>{member.total_xp} XP</Text>
            </View>
          ))}
          {waiting.map(([id]) => (
            <View key={id} style={styles.row}>
              <Text style={[styles.muted, styles.grow]}>{label(id)}</Text>
              <Text style={styles.muted}>No workouts yet</Text>
            </View>
          ))}
        </Card>
      )}
      <Card>
        <Text style={styles.heading}>Invite code</Text>
        <Text selectable style={styles.title}>
          {squad.invite_code}
        </Text>
        <Button
          kind="secondary"
          title="Share invite"
          onPress={() =>
            void Share.share({
              message: `Join my FitPulse squad "${squad.name}" with the code ${squad.invite_code}`,
            })
          }
        />
      </Card>
    </ScrollView>
  );
}

interface AddSquadProps {
  onAdded: (squad: Squad) => Promise<void>;
  onCancel?: () => void;
}

function AddSquad({ onAdded, onCancel }: AddSquadProps) {
  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const { busy, error, run } = useAction();

  return (
    <ScrollView contentContainerStyle={styles.screen} keyboardShouldPersistTaps="handled">
      <Text style={styles.title}>Add a squad</Text>
      <ErrorText>{error}</ErrorText>
      <Card>
        <Field
          label="Invite code"
          value={code}
          onChangeText={setCode}
          autoCapitalize="characters"
          autoCorrect={false}
        />
        <Button
          title="Join squad"
          disabled={busy || code.trim() === ''}
          onPress={() => run(async () => onAdded(await api.joinSquad(code.trim())))}
        />
      </Card>
      <Card>
        <Field label="New squad name" value={name} onChangeText={setName} maxLength={100} />
        <Button
          title="Create squad"
          disabled={busy || name.trim() === ''}
          onPress={() => run(async () => onAdded(await api.createSquad(name.trim())))}
        />
      </Card>
      {onCancel && <Button kind="secondary" title="Back" onPress={onCancel} />}
    </ScrollView>
  );
}
