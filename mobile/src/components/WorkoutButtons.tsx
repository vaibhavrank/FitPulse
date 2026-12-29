import { View } from 'react-native';

import { Button, styles } from './ui';

interface Props {
  paused: boolean;
  busy: boolean;
  /** Without this there is no Pause button. */
  onPause?: () => void;
  onResume: () => void;
  /** Without this there is no Replay button. */
  onReplay?: () => void;
  onFinish: () => void;
  onDiscard: () => void;
}

/** What the user can do with a workout in progress. */
export function WorkoutButtons(props: Props) {
  const { paused, busy, onPause, onResume, onReplay, onFinish, onDiscard } = props;
  const discard = <Button kind="danger" title="Discard" disabled={busy} onPress={onDiscard} />;
  if (!paused) {
    return (
      <View style={styles.row}>
        <View style={styles.grow}>{discard}</View>
        {onPause && (
          <View style={styles.grow}>
            <Button kind="secondary" title="Pause" disabled={busy} onPress={onPause} />
          </View>
        )}
        <View style={styles.grow}>
          <Button title="Finish" busy={busy} onPress={onFinish} />
        </View>
      </View>
    );
  }
  return (
    <>
      <View style={styles.row}>
        {onReplay && (
          <View style={styles.grow}>
            <Button kind="secondary" title="Replay" disabled={busy} onPress={onReplay} />
          </View>
        )}
        <View style={styles.grow}>
          <Button title="Resume" busy={busy} onPress={onResume} />
        </View>
      </View>
      <View style={styles.row}>
        <View style={styles.grow}>{discard}</View>
        <View style={styles.grow}>
          <Button kind="secondary" title="Finish" disabled={busy} onPress={onFinish} />
        </View>
      </View>
    </>
  );
}
