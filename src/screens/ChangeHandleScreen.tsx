import React, { useState } from 'react';
import {
  View, Text, TouchableOpacity, StyleSheet, SafeAreaView, ScrollView,
  KeyboardAvoidingView, Platform, ActivityIndicator,
} from 'react-native';
import { Colors } from '../theme/colors';
import { Font } from '../theme/typography';
import { db } from '../firebase/config';
import { changeUsername } from '../firebase/profiles';
import { primeProfile } from '../hooks/useProfile';
import { HandleField, useHandleChoice } from '../components/HandlePicker';
import type { UserProfile } from '../firebase/firestore';

interface Props {
  profile: UserProfile;
  onCancel: () => void;
  onChanged: (p: UserProfile) => void;
}

// Pick a new handle: shuffle the generator, or type your own. Every candidate is checked against
// the handle reservations as you go, and saving moves it in one step (new one reserved, old one
// released), so there are never duplicates.
export default function ChangeHandleScreen({ profile, onCancel, onChanged }: Props) {
  const choice = useHandleChoice(profile.username);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const save = async () => {
    if (!choice.canSave) return;
    setSaving(true);
    setError('');
    try {
      const username = await changeUsername(db, profile.uid, profile.username, choice.username);
      const { phoneNumber, ...publicPart } = profile;
      const next = { ...publicPart, username, updatedAt: Date.now() };
      primeProfile(next);
      onChanged({ ...next, phoneNumber });
    } catch (e) {
      const denied = (e as { code?: string })?.code === 'permission-denied';
      setError(denied ? 'Someone just took that handle. Try another.' : 'Could not save. Check your connection and try again.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <SafeAreaView style={s.container}>
      <View style={s.topBar}>
        <TouchableOpacity onPress={onCancel} disabled={saving} hitSlop={hit}>
          <Text style={s.topBtn}>CANCEL</Text>
        </TouchableOpacity>
        <Text style={s.topTitle}>Change handle</Text>
        <TouchableOpacity onPress={save} disabled={saving || !choice.canSave} hitSlop={hit}>
          {saving
            ? <ActivityIndicator color={Colors.rust} />
            : <Text style={[s.topBtn, s.topBtnStrong, !choice.canSave && s.disabled]}>SAVE</Text>}
        </TouchableOpacity>
      </View>

      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1 }}>
        <ScrollView contentContainerStyle={s.inner} keyboardShouldPersistTaps="handled">
          <Text style={s.label}>CURRENT HANDLE</Text>
          <Text style={s.current}>@{profile.username}</Text>

          <Text style={s.label}>NEW HANDLE</Text>
          <HandleField choice={choice} disabled={saving} />

          {error ? <Text style={s.error}>{error}</Text> : null}

          <Text style={s.fine}>
            Your old handle, @{profile.username}, becomes available to other people. Your posts and
            reviews switch to the new one.
          </Text>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const hit = { top: 12, bottom: 12, left: 12, right: 12 };

const s = StyleSheet.create({
  container: { flex: 1, backgroundColor: Colors.background },
  topBar: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingHorizontal: 20, paddingVertical: 14,
    borderBottomWidth: 1, borderBottomColor: Colors.border,
  },
  topTitle: { fontFamily: Font.display, fontSize: 16, color: Colors.cream },
  topBtn: { fontFamily: Font.label, fontSize: 14, color: Colors.mutedText, letterSpacing: 1 },
  topBtnStrong: { color: Colors.rust },
  disabled: { opacity: 0.4 },
  inner: { paddingHorizontal: 20, paddingTop: 28, paddingBottom: 48 },
  label: { fontFamily: Font.label, fontSize: 12, color: Colors.amberText, letterSpacing: 1, marginBottom: 8 },
  current: { fontFamily: Font.display, fontSize: 22, color: Colors.mutedText, marginBottom: 28 },
  error: { fontFamily: Font.label, fontSize: 15, color: Colors.rust, marginTop: 14 },
  fine: { fontFamily: Font.body, fontSize: 15, lineHeight: 22, color: Colors.mutedText, marginTop: 24 },
});
