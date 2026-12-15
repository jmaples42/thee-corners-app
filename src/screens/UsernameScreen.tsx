import React, { useState } from 'react';
import {
  View, Text, TouchableOpacity, StyleSheet,
  SafeAreaView, KeyboardAvoidingView, Platform, ActivityIndicator,
} from 'react-native';
import { Colors } from '../theme/colors';
import { Font } from '../theme/typography';
import { track } from '../analytics/track';
import { HandleField, useHandleChoice } from '../components/HandlePicker';
import { UserProfile } from '../firebase/firestore';
import { db } from '../firebase/config';
import { createAccount } from '../firebase/profiles';
import StepDots from '../components/StepDots';

interface Props {
  uid: string;
  phoneNumber: string;
  onComplete: (profile: UserProfile) => void;
  // Where this sits in the first-run intro (shows the step dots).
  step?: { index: number; total: number };
}

// New accounts start with a generated handle (already checked for availability) so nobody has to
// invent one; they can keep it, shuffle, or type their own. Choosing it creates the account.
export default function UsernameScreen({ uid, phoneNumber, onComplete, step }: Props) {
  const choice = useHandleChoice();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const submit = async () => {
    setSaving(true);
    setError('');
    try {
      // The profile still carries an empty genres list: the profile rules expect one.
      const profile = await createAccount(db, { uid, phoneNumber, username: choice.username, genres: [] });
      track('handle_chosen', { typed: choice.typed });
      onComplete(profile);
    } catch (e) {
      // Someone claimed the handle between the check and now: the handle batch is refused.
      setError((e as { code?: string })?.code === 'permission-denied'
        ? 'Someone just took that handle. Shuffle or type another.'
        : 'Could not save your profile. Try again.');
      setSaving(false);
    }
  };

  return (
    <SafeAreaView style={s.container}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} style={s.inner}>
        <View style={s.header}>
          {step ? <View style={s.dots}><StepDots index={step.index} total={step.total} /></View> : null}
          <Text style={s.title}>Here's your</Text>
          <Text style={s.titleItalic}>handle.</Text>
          <View style={s.rule} />
          <Text style={s.sub}>THIS IS HOW OTHERS WILL SEE YOU</Text>
          <Text style={s.hint}>Keep it, shuffle for another, or type your own.</Text>
        </View>

        <HandleField choice={choice} />

        <TouchableOpacity
          style={[s.btn, (!choice.canSave || saving) && s.btnDisabled]}
          onPress={submit}
          disabled={!choice.canSave || saving}
        >
          {choice.status === 'checking' || saving
            ? <ActivityIndicator color={Colors.onRust} />
            : <Text style={s.btnText}>{choice.typed ? 'CONTINUE' : 'USE THIS HANDLE'}</Text>}
        </TouchableOpacity>
        {error ? <Text style={s.error}>{error}</Text> : null}
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  container: { flex: 1, backgroundColor: Colors.background },
  inner: { flex: 1, paddingHorizontal: 32, justifyContent: 'center' },
  header: { marginBottom: 40 },
  dots: { marginBottom: 28 },
  title: { fontFamily: Font.body, fontSize: 36, color: Colors.cream },
  titleItalic: { fontFamily: Font.display, fontSize: 42, color: Colors.cream, marginTop: -8 },
  rule: { width: 80, height: 1, backgroundColor: Colors.rust, marginVertical: 14 },
  sub: { fontFamily: Font.label, fontSize: 12, color: Colors.amberText, letterSpacing: 1 },
  hint: { fontFamily: Font.body, fontSize: 16, color: Colors.mutedText, marginTop: 10 },
  btn: { backgroundColor: Colors.rust, paddingVertical: 16, alignItems: 'center', marginTop: 8 },
  btnDisabled: { opacity: 0.4 },
  btnText: { fontFamily: Font.label, fontSize: 14, color: Colors.onRust, letterSpacing: 1 },
  error: { fontFamily: Font.body, fontSize: 15, color: Colors.rust, marginTop: 14, textAlign: 'center' },
});
