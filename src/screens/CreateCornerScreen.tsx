import React, { useState } from 'react';
import {
  View, Text, TextInput, TouchableOpacity, StyleSheet, Alert,
  SafeAreaView, ScrollView, KeyboardAvoidingView, Platform, ActivityIndicator,
} from 'react-native';
import { Colors } from '../theme/colors';
import { Font } from '../theme/typography';
import { track } from '../analytics/track';
import { createCorner, createInvites } from '../firebase/firestore';
import { PRIVATE_CORNER_LIMIT, MAX_INVITES_AT_ONCE } from '../config/corners';
import InvitePicker, { Invitee, sendInviteText } from '../components/InvitePicker';
import VisibilityChoice from '../components/VisibilityChoice';

interface Props {
  currentUid: string;
  currentPhone: string;
  username: string;
  onCreated: (cornerId: string, cornerName: string, isPublic: boolean) => void;
  onCancel: () => void;
}

export default function CreateCornerScreen({ currentUid, currentPhone, username, onCreated, onCancel }: Props) {
  const [name, setName] = useState('');
  const [isPublic, setIsPublic] = useState(false);
  const [invitees, setInvitees] = useState<Invitee[]>([]);
  const [loading, setLoading] = useState(false);

  // A private corner holds 20 including you; public ones have no limit, but invites go out in batches.
  const maxInvitees = isPublic ? MAX_INVITES_AT_ONCE : PRIVATE_CORNER_LIMIT - 1;

  // Switching to private can leave more people picked than fit.
  const changeVisibility = (value: boolean) => {
    setIsPublic(value);
    if (!value) setInvitees(prev => prev.slice(0, PRIVATE_CORNER_LIMIT - 1));
  };

  const handleCreate = async () => {
    const trimmed = name.trim();
    if (!trimmed) return;
    setLoading(true);
    try {
      const cornerId = await createCorner({
        name: trimmed,
        ownerUid: currentUid,
        memberUids: [currentUid], // everyone else joins by accepting an invite, or by being approved
        createdAt: Date.now(),
        isPublic,
        lastActivityAt: Date.now(),
      });

      track('corner_created', { public: isPublic, count: invitees.length });
      const finish = () => onCreated(cornerId, trimmed, isPublic);
      if (invitees.length === 0) {
        finish();
        return;
      }

      const phones = invitees.map(i => i.phone);
      try {
        await createInvites({ id: cornerId, name: trimmed }, { uid: currentUid, username }, phones);
      } catch (e) {
        console.error(e);
        Alert.alert('Corner created', "We couldn't send the invites. You can add people again from the corner.", [
          { text: 'OK', onPress: finish },
        ]);
        return;
      }
      Alert.alert(
        'Invites sent',
        'They can join from their Corners tab. Want to text them too, so they know to look?',
        [
          { text: 'Not now', style: 'cancel', onPress: finish },
          { text: 'Send text', onPress: () => { sendInviteText(username, trimmed, phones); finish(); } },
        ]
      );
    } catch (e) {
      console.error(e);
      Alert.alert("Couldn't create the corner", 'Check your connection and try again.');
    } finally {
      setLoading(false);
    }
  };

  const canCreate = name.trim().length > 0;

  return (
    <SafeAreaView style={s.container}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} style={{ flex: 1 }}>
        <View style={s.navBar}>
          <TouchableOpacity onPress={onCancel}>
            <Text style={s.cancelBtn}>Cancel</Text>
          </TouchableOpacity>
          <Text style={s.navTitle}>New Corner</Text>
          <View style={{ width: 50 }} />
        </View>

        <ScrollView style={s.scroll} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
          <View style={s.section}>
            <Text style={s.label}>CORNER NAME</Text>
            <TextInput
              style={s.nameInput}
              value={name}
              onChangeText={setName}
              placeholder="Give it a name..."
              placeholderTextColor={Colors.mutedText}
              maxLength={40}
              autoFocus
            />
          </View>

          <View style={s.section}>
            <Text style={s.label}>WHO CAN SEE IT</Text>
            <Text style={s.hint}>Choose carefully: this can't be changed after the corner is made.</Text>
            <VisibilityChoice isPublic={isPublic} onChange={changeVisibility} />
          </View>

          <View style={s.section}>
            <Text style={s.label}>INVITE PEOPLE</Text>
            <Text style={s.hint}>
              Invitees tap to accept, so nobody is added without saying yes. You can add more people any time.
            </Text>
            <InvitePicker
              invitees={invitees}
              onChange={setInvitees}
              max={maxInvitees}
              blockedPhones={[currentPhone]}
            />
          </View>

          <TouchableOpacity
            style={[s.createBtn, !canCreate && s.createBtnDisabled]}
            onPress={handleCreate}
            disabled={!canCreate || loading}
            activeOpacity={0.8}
          >
            {loading
              ? <ActivityIndicator color={Colors.onRust} />
              : <Text style={s.createBtnText}>CREATE CORNER</Text>}
          </TouchableOpacity>

          <View style={{ height: 60 }} />
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  container: { flex: 1, backgroundColor: Colors.background },
  navBar: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingHorizontal: 20, paddingVertical: 14,
    borderBottomWidth: 1, borderBottomColor: Colors.border,
  },
  cancelBtn: { fontFamily: Font.label, fontSize: 12, color: Colors.mutedText, letterSpacing: 1 },
  navTitle: { fontFamily: Font.display, fontSize: 18, color: Colors.cream },
  scroll: { flex: 1 },
  section: { paddingHorizontal: 20, marginTop: 28 },
  label: { fontFamily: Font.label, fontSize: 12, color: Colors.amberText, letterSpacing: 1, marginBottom: 8 },
  hint: { fontFamily: Font.body, fontSize: 14, color: Colors.mutedText, marginBottom: 14, lineHeight: 21 },
  nameInput: {
    borderWidth: 1, borderColor: Colors.border, backgroundColor: Colors.cardBg,
    padding: 16, fontFamily: Font.body, fontSize: 19, color: Colors.cream,
  },
  createBtn: {
    backgroundColor: Colors.rust, paddingVertical: 18,
    marginHorizontal: 20, alignItems: 'center', marginTop: 36,
  },
  createBtnDisabled: { opacity: 0.4 },
  createBtnText: { fontFamily: Font.label, fontSize: 13, color: Colors.onRust, letterSpacing: 1 },
});
