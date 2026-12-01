import { Image } from 'expo-image';
import * as ImagePicker from 'expo-image-picker';
import { useState } from 'react';
import { KeyboardAvoidingView, Platform, View } from 'react-native';

import { Button, ChipRow, EmptyState, flash, Glass, Icon, Row, Screen, ScreenHeader, T, Tap, TextField, Toast } from '../components';
import { submitReport, type ReportKind } from '../lib/bug-reports';
import { useAuth } from '../state/auth';
import { colors } from '../theme/tokens';

const KINDS: { label: string; kind: ReportKind }[] = [
  { label: 'Bug', kind: 'bug' },
  { label: 'Issue', kind: 'issue' },
  { label: 'Idea', kind: 'idea' },
];

/** Settings › Support › Report a problem: title, details and an optional screenshot go straight to the `bug_reports` table. */
export default function ReportProblem() {
  const { user } = useAuth();
  const [kind, setKind] = useState<ReportKind>('bug');
  const [title, setTitle] = useState('');
  const [details, setDetails] = useState('');
  const [shot, setShot] = useState<ImagePicker.ImagePickerAsset | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);

  const pick = async () => {
    setError(null);
    try {
      const res = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.8 });
      if (!res.canceled && res.assets[0]) setShot(res.assets[0]);
    } catch {
      setError('Could not open your photos. Allow photo access in Settings and try again.');
    }
  };

  const send = async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await submitReport({ kind, title, description: details, screenshot: shot ? { uri: shot.uri, mimeType: shot.mimeType } : null });
      setSent(true);
      flash('Report sent. Thank you!');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not send your report. Try again.');
    } finally {
      setBusy(false);
    }
  };

  if (!user) {
    return (
      <Screen top={4} gap={16} backdrop={{ pattern: 'dots', mesh: 'peach' }}>
        <ScreenHeader title="Report a problem" />
        <EmptyState icon="users" title="Sign in to send a report" body="So we can follow up with you." action="Sign in" href="/login" />
      </Screen>
    );
  }

  if (sent) {
    return (
      <Screen top={4} gap={16} backdrop={{ pattern: 'dots', mesh: 'peach' }}>
        <ScreenHeader title="Report a problem" />
        <EmptyState icon="mail" title="Report sent" body="Thanks for helping us improve Zoyra. We read every report." action="Done" href="/settings-hub" />
        <Button
          label="Send another"
          variant="secondary"
          onPress={() => {
            setSent(false);
            setTitle('');
            setDetails('');
            setShot(null);
          }}
        />
      </Screen>
    );
  }

  const ready = title.trim().length >= 3 && details.trim().length >= 5;
  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <Screen top={4} gap={16} backdrop={{ pattern: 'dots', mesh: 'peach' }} contentStyle={{ flexGrow: 1 }}>
        <ScreenHeader title="Report a problem" />
        <T size={14} color={colors.textSecondary} lineHeight={21}>
          Tell us what went wrong. Your app version and device model are added automatically.
        </T>

        <ChipRow options={KINDS.map((k) => k.label)} initial={KINDS.findIndex((k) => k.kind === kind)} onChange={(i) => setKind(KINDS[i].kind)} />

        <TextField label="Title" value={title} onChangeText={setTitle} placeholder="Short summary" maxLength={120} returnKeyType="next" />
        <TextField
          label="What happened?"
          value={details}
          onChangeText={setDetails}
          placeholder="Steps to reproduce, what you expected, what you saw"
          multiline
          maxLength={4000}
          textAlignVertical="top"
          style={{ minHeight: 140 }}
        />

        {shot ? (
          <Glass radius={20} padding={12}>
            <Row gap={12}>
              <Image source={{ uri: shot.uri }} style={{ width: 64, height: 64, borderRadius: 12 }} contentFit="cover" accessibilityIgnoresInvertColors />
              <T size={14} style={{ flex: 1 }} numberOfLines={1}>
                Screenshot attached
              </T>
              <Tap onPress={() => setShot(null)} accessibilityLabel="Remove screenshot" style={{ minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' }}>
                <Icon name="close" size={20} color={colors.textSecondary} />
              </Tap>
            </Row>
          </Glass>
        ) : (
          <Button label="Attach a screenshot" variant="glass" icon="image" onPress={() => void pick()} />
        )}

        {error ? <Toast icon="info" iconColor={colors.error} message={error} /> : null}

        <View style={{ flexGrow: 1 }} />
        <Button label={busy ? 'Sending…' : 'Send report'} variant={ready && !busy ? 'primary' : 'disabled'} onPress={ready ? () => void send() : undefined} />
      </Screen>
    </KeyboardAvoidingView>
  );
}
