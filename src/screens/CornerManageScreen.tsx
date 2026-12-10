import React, { useEffect, useState } from 'react';
import {
  View, Text, TouchableOpacity, StyleSheet, Alert, SafeAreaView, ScrollView, ActivityIndicator,
  KeyboardAvoidingView, Platform,
} from 'react-native';
import { Colors } from '../theme/colors';
import { Font } from '../theme/typography';
import {
  Corner, Invite, JoinRequest, createInvites, declineInvite, setCornerPublic, approveJoinRequest,
  removeJoinRequest, subscribeToJoinRequests, subscribeToSentInvites,
} from '../firebase/firestore';
import { PRIVATE_CORNER_LIMIT, MAX_INVITES_AT_ONCE } from '../config/corners';
import { formatPhone } from '../utils/phone';
import InvitePicker, { Invitee, sendInviteText } from '../components/InvitePicker';
import VisibilityChoice from '../components/VisibilityChoice';

interface Props {
  corner: Corner;
  currentUid: string;
  currentPhone: string;
  username: string;
  onBack: () => void;
}

// The owner's page for a corner: who can see it, who is waiting to get in, and adding people.
export default function CornerManageScreen({ corner, currentUid, currentPhone, username, onBack }: Props) {
  const [requests, setRequests] = useState<JoinRequest[]>([]);
  const [sent, setSent] = useState<Invite[]>([]);
  const [invitees, setInvitees] = useState<Invitee[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [sending, setSending] = useState(false);

  useEffect(() => subscribeToJoinRequests(corner.id, setRequests), [corner.id]);
  useEffect(() => subscribeToSentInvites(corner.id, currentUid, setSent), [corner.id, currentUid]);

  const members = corner.memberUids.length;
  // Private corners hold 20 including people who've been invited and haven't answered yet.
  const room = corner.isPublic ? MAX_INVITES_AT_ONCE : Math.max(0, PRIVATE_CORNER_LIMIT - members - sent.length);
  const invitePhones = sent.map(i => i.phone);

  const changeVisibility = (toPublic: boolean) => {
    if (!toPublic && members > PRIVATE_CORNER_LIMIT) {
      Alert.alert(
        "Can't make it private yet",
        `Private corners hold ${PRIVATE_CORNER_LIMIT} people and this one has ${members}.`
      );
      return;
    }
    Alert.alert(
      toPublic ? 'Make this corner public?' : 'Make this corner private?',
      toPublic
        ? 'Anyone in Corners will be able to find it, read its messages and drops, and ask to join. You approve who gets in.'
        : `It leaves the public list and only members can read it. People already in stay in, and you can add up to ${PRIVATE_CORNER_LIMIT} in all.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: toPublic ? 'Make public' : 'Make private',
          onPress: () => {
            setCornerPublic(corner.id, toPublic).catch(e => {
              console.error(e);
              Alert.alert("Couldn't change it", 'Check your connection and try again.');
            });
          },
        },
      ]
    );
  };

  const decide = async (r: JoinRequest, approve: boolean) => {
    setBusy(r.uid);
    try {
      if (approve) await approveJoinRequest(corner.id, r.uid);
      else await removeJoinRequest(corner.id, r.uid);
    } catch (e) {
      console.error(e);
      Alert.alert(
        "Couldn't do that",
        approve && !corner.isPublic
          ? `This corner is full (${PRIVATE_CORNER_LIMIT} people). Make it public to let more in.`
          : 'Check your connection and try again.'
      );
    } finally {
      setBusy(null);
    }
  };

  const sendInvites = async () => {
    if (invitees.length === 0) return;
    setSending(true);
    const phones = invitees.map(i => i.phone);
    try {
      await createInvites({ id: corner.id, name: corner.name }, { uid: currentUid, username }, phones);
      setInvitees([]);
      Alert.alert(
        'Invites sent',
        'They can join from their Connect tab. Want to text them too, so they know to look?',
        [
          { text: 'Not now', style: 'cancel' },
          { text: 'Send text', onPress: () => sendInviteText(username, corner.name, phones) },
        ]
      );
    } catch (e) {
      console.error(e);
      Alert.alert("Couldn't send the invites", 'Check your connection and try again.');
    } finally {
      setSending(false);
    }
  };

  const cancelInvite = (invite: Invite) => {
    declineInvite(invite).catch(e => console.error(e));
  };

  return (
    <SafeAreaView style={s.container}>
      <View style={s.header}>
        <TouchableOpacity onPress={onBack} style={s.backBtn} hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}>
          <Text style={s.backText}>←</Text>
        </TouchableOpacity>
        <View style={s.headerCenter}>
          <Text style={s.title} numberOfLines={1}>{corner.name}</Text>
          <Text style={s.sub}>{members} {members === 1 ? 'MEMBER' : 'MEMBERS'} · {corner.isPublic ? 'PUBLIC' : 'PRIVATE'}</Text>
        </View>
        <View style={{ width: 40 }} />
      </View>

      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1 }}>
        <ScrollView showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
          <View style={s.section}>
            <Text style={s.label}>WHO CAN SEE IT</Text>
            <VisibilityChoice isPublic={corner.isPublic} onChange={changeVisibility} />
          </View>

          {(corner.isPublic || requests.length > 0) && (
            <View style={s.section}>
              <Text style={s.label}>ASKING TO JOIN{requests.length ? ` · ${requests.length}` : ''}</Text>
              {requests.length === 0 ? (
                <Text style={s.hint}>No one is waiting. People who find this corner can ask to join, and they show up here.</Text>
              ) : requests.map(r => (
                <View key={r.uid} style={s.row}>
                  <Text style={s.rowName} numberOfLines={1}>@{r.username}</Text>
                  {busy === r.uid ? (
                    <ActivityIndicator color={Colors.rust} />
                  ) : (
                    <View style={s.rowActions}>
                      <TouchableOpacity style={s.approveBtn} onPress={() => decide(r, true)}>
                        <Text style={s.approveText}>APPROVE</Text>
                      </TouchableOpacity>
                      <TouchableOpacity style={s.declineBtn} onPress={() => decide(r, false)}>
                        <Text style={s.declineText}>DECLINE</Text>
                      </TouchableOpacity>
                    </View>
                  )}
                </View>
              ))}
            </View>
          )}

          <View style={s.section}>
            <Text style={s.label}>ADD PEOPLE</Text>
            <Text style={s.hint}>
              {corner.isPublic
                ? 'They get an invitation and tap to accept, so nobody is added without saying yes.'
                : `${members + sent.length} of ${PRIVATE_CORNER_LIMIT} places taken, counting invitations still waiting. Invitees tap to accept.`}
            </Text>
            <InvitePicker
              invitees={invitees}
              onChange={setInvitees}
              max={Math.min(room, MAX_INVITES_AT_ONCE)}
              blockedPhones={[currentPhone, ...invitePhones]}
            />
            {invitees.length > 0 && (
              <TouchableOpacity style={s.sendBtn} onPress={sendInvites} disabled={sending} activeOpacity={0.8}>
                {sending
                  ? <ActivityIndicator color={Colors.onRust} />
                  : <Text style={s.sendText}>SEND {invitees.length === 1 ? 'INVITE' : `${invitees.length} INVITES`}</Text>}
              </TouchableOpacity>
            )}
          </View>

          {sent.length > 0 && (
            <View style={s.section}>
              <Text style={s.label}>INVITED, NOT JOINED YET</Text>
              {sent.map(i => (
                <View key={i.id} style={s.row}>
                  <Text style={s.rowName}>{formatPhone(i.phone)}</Text>
                  <TouchableOpacity onPress={() => cancelInvite(i)} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
                    <Text style={s.declineText}>CANCEL</Text>
                  </TouchableOpacity>
                </View>
              ))}
            </View>
          )}

          <View style={{ height: 60 }} />
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  container: { flex: 1, backgroundColor: Colors.background },
  header: {
    flexDirection: 'row', alignItems: 'center',
    paddingHorizontal: 16, paddingVertical: 14,
    borderBottomWidth: 1, borderBottomColor: Colors.border,
  },
  backBtn: { width: 40, alignItems: 'flex-start' },
  backText: { fontSize: 22, color: Colors.cream },
  headerCenter: { flex: 1, alignItems: 'center' },
  title: { fontFamily: Font.display, fontSize: 16, color: Colors.cream },
  sub: { fontFamily: Font.label, fontSize: 12, color: Colors.mutedText, letterSpacing: 1, marginTop: 2 },
  section: { paddingHorizontal: 20, marginTop: 28 },
  label: { fontFamily: Font.label, fontSize: 12, color: Colors.amberText, letterSpacing: 1, marginBottom: 8 },
  hint: { fontFamily: Font.body, fontSize: 14, color: Colors.mutedText, marginBottom: 14, lineHeight: 21 },
  row: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12,
    borderWidth: 1, borderColor: Colors.border, backgroundColor: Colors.cardBg,
    paddingHorizontal: 14, paddingVertical: 12, marginBottom: 8,
  },
  rowName: { flex: 1, fontFamily: Font.strong, fontSize: 16, color: Colors.cream },
  rowActions: { flexDirection: 'row', gap: 8 },
  approveBtn: { backgroundColor: Colors.rust, paddingHorizontal: 14, paddingVertical: 9 },
  approveText: { fontFamily: Font.label, fontSize: 12, color: Colors.onRust, letterSpacing: 1 },
  declineBtn: { borderWidth: 1, borderColor: Colors.border, paddingHorizontal: 14, paddingVertical: 9 },
  declineText: { fontFamily: Font.label, fontSize: 12, color: Colors.mutedText, letterSpacing: 1 },
  sendBtn: { backgroundColor: Colors.rust, paddingVertical: 16, alignItems: 'center', marginTop: 20 },
  sendText: { fontFamily: Font.label, fontSize: 13, color: Colors.onRust, letterSpacing: 1 },
});
