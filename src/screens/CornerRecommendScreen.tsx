import React, { useEffect, useState } from 'react';
import {
  View, Text, TextInput, TouchableOpacity, StyleSheet, Alert, SafeAreaView, ScrollView, ActivityIndicator,
  KeyboardAvoidingView, Platform,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Colors } from '../theme/colors';
import { Font } from '../theme/typography';
import {
  Corner, Recommendation, RecommendTarget, recommendPeople, removeRecommendation,
  subscribeToMyRecommendations,
} from '../firebase/firestore';
import { db } from '../firebase/config';
import { findByHandle } from '../firebase/profiles';
import { formatPhone } from '../utils/phone';
import { useProfile } from '../hooks/useProfile';
import InvitePicker, { Invitee } from '../components/InvitePicker';

interface Props {
  corner: Corner;
  currentUid: string;
  currentPhone: string;
  username: string;
  onBack: () => void;
}

// Most people one member can put forward in a single go.
const MAX_AT_ONCE = 10;

// The person's own label for a recommendation: their handle, the contact's name, or the number.
export const recommendationLabel = (r: Recommendation) =>
  r.targetUsername ? `@${r.targetUsername}` : r.name || (r.phone ? formatPhone(r.phone) : 'Someone');

// A member of a private corner suggests people to its owner. The owner decides; if they say yes the
// person gets an ordinary invitation. Nothing is shown to anyone but the owner and the member.
export default function CornerRecommendScreen({ corner, currentUid, currentPhone, username, onBack }: Props) {
  const owner = useProfile(corner.ownerUid);
  const ownerName = owner?.username ? `@${owner.username}` : 'the owner';

  const [mine, setMine] = useState<Recommendation[]>([]);
  const [handles, setHandles] = useState<Extract<RecommendTarget, { kind: 'user' }>[]>([]);
  const [phones, setPhones] = useState<Invitee[]>([]);
  const [handleInput, setHandleInput] = useState('');
  const [handleError, setHandleError] = useState('');
  const [looking, setLooking] = useState(false);
  const [sending, setSending] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);

  useEffect(() => subscribeToMyRecommendations(corner.id, currentUid, setMine), [corner.id, currentUid]);

  const pendingIds = new Set(mine.map(r => r.id));
  const total = handles.length + phones.length;

  const addHandle = async () => {
    const typed = handleInput.trim();
    if (!typed || looking) return;
    setHandleError('');
    setLooking(true);
    try {
      const found = await findByHandle(db, typed);
      if (!found) setHandleError("Nobody has that handle. Check the spelling, or recommend them by phone number below.");
      else if (found.uid === currentUid) setHandleError("That's you.");
      else if (corner.memberUids.includes(found.uid)) setHandleError(`@${found.username} is already in this corner.`);
      else if (pendingIds.has(`u_${found.uid}`) || handles.some(h => h.uid === found.uid)) setHandleError(`@${found.username} has already been recommended.`);
      else {
        setHandles(h => [...h, { kind: 'user', uid: found.uid, username: found.username }]);
        setHandleInput('');
      }
    } catch (e) {
      console.error(e);
      setHandleError("Couldn't look that up. Check your connection and try again.");
    } finally {
      setLooking(false);
    }
  };

  const send = async () => {
    if (total === 0) return;
    setSending(true);
    const targets: RecommendTarget[] = [
      ...handles,
      ...phones.map(p => ({ kind: 'phone' as const, phone: p.phone, name: p.name })),
    ];
    try {
      await recommendPeople(corner.id, { uid: currentUid, username }, targets);
      setHandles([]);
      setPhones([]);
      Alert.alert('Sent to the owner', `${ownerName} will see who you suggested and decide. You can take a suggestion back below until they do.`);
    } catch (e) {
      console.error(e);
      Alert.alert(
        "Couldn't send that",
        'Someone on the list may already have been recommended, or joined, or the corner is no longer private. Check your connection and try again.'
      );
    } finally {
      setSending(false);
    }
  };

  const withdraw = async (r: Recommendation) => {
    setBusy(r.id);
    try {
      await removeRecommendation(corner.id, r.id);
    } catch (e) {
      console.error(e);
      Alert.alert("Couldn't take that back", 'Check your connection and try again.');
    } finally {
      setBusy(null);
    }
  };

  // Numbers already suggested (by anyone's recommendation you can see: your own) can't be added twice.
  const blockedPhones = [currentPhone, ...mine.map(r => r.phone).filter((p): p is string => !!p)];

  return (
    <SafeAreaView style={s.container}>
      <View style={s.header}>
        <TouchableOpacity onPress={onBack} style={s.backBtn} hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}>
          <Text style={s.backText}>←</Text>
        </TouchableOpacity>
        <View style={s.headerCenter}>
          <Text style={s.title} numberOfLines={1}>{corner.name}</Text>
          <Text style={s.sub}>RECOMMEND SOMEONE</Text>
        </View>
        <View style={{ width: 40 }} />
      </View>

      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1 }}>
        <ScrollView showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
          <View style={s.section}>
            <View style={s.card}>
              <Text style={s.cardTitle}>HOW IT WORKS</Text>
              <Text style={s.cardBody}>
                This corner is private, so only {ownerName} can bring people in. Suggest someone and they will see it,
                along with your name. If they say yes, that person gets an invitation and chooses whether to join.
                Nobody else in the corner sees your suggestion, and the person isn't told you made it.
              </Text>
            </View>
          </View>

          <View style={s.section}>
            <Text style={s.label}>SOMEONE ALREADY IN CORNERS</Text>
            {handles.map(h => (
              <View key={h.uid} style={s.chip}>
                <Text style={s.chipName}>@{h.username}</Text>
                <TouchableOpacity
                  onPress={() => setHandles(list => list.filter(x => x.uid !== h.uid))}
                  hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                  accessibilityLabel="Remove"
                >
                  <Ionicons name="close" size={18} color={Colors.mutedText} />
                </TouchableOpacity>
              </View>
            ))}
            {handles.length + phones.length < MAX_AT_ONCE && (
              <View style={s.inputRow}>
                <View style={s.handleBox}>
                  <Text style={s.at}>@</Text>
                  <TextInput
                    style={s.handleInput}
                    value={handleInput}
                    onChangeText={t => { setHandleInput(t.toLowerCase().replace(/[^a-z0-9_@]/g, '')); if (handleError) setHandleError(''); }}
                    placeholder="their_handle"
                    placeholderTextColor={Colors.mutedText}
                    autoCapitalize="none"
                    autoCorrect={false}
                    maxLength={21}
                    onSubmitEditing={addHandle}
                  />
                </View>
                <TouchableOpacity style={[s.addBtn, !handleInput.trim() && s.addBtnOff]} onPress={addHandle} disabled={!handleInput.trim() || looking}>
                  {looking ? <ActivityIndicator color={Colors.onRust} /> : <Text style={s.addBtnText}>ADD</Text>}
                </TouchableOpacity>
              </View>
            )}
            {handleError ? <Text style={s.errorText}>{handleError}</Text> : null}
          </View>

          <View style={s.section}>
            <Text style={s.label}>SOMEONE NOT ON CORNERS YET</Text>
            <InvitePicker
              invitees={phones}
              onChange={setPhones}
              max={Math.max(0, MAX_AT_ONCE - handles.length)}
              blockedPhones={blockedPhones}
            />
            <Text style={s.fine}>
              The owner will see the name from your contacts (or the number, if you typed one) so they know who you mean.
            </Text>
          </View>

          {total > 0 && (
            <View style={s.section}>
              <TouchableOpacity style={s.sendBtn} onPress={send} disabled={sending} activeOpacity={0.8}>
                {sending
                  ? <ActivityIndicator color={Colors.onRust} />
                  : <Text style={s.sendText}>RECOMMEND {total === 1 ? '1 PERSON' : `${total} PEOPLE`}</Text>}
              </TouchableOpacity>
            </View>
          )}

          {mine.length > 0 && (
            <View style={s.section}>
              <Text style={s.label}>YOUR RECOMMENDATIONS · WAITING ON {ownerName.toUpperCase()}</Text>
              {mine.map(r => (
                <View key={r.id} style={s.chip}>
                  <Text style={s.chipName} numberOfLines={1}>{recommendationLabel(r)}</Text>
                  {busy === r.id ? (
                    <ActivityIndicator color={Colors.rust} />
                  ) : (
                    <TouchableOpacity onPress={() => withdraw(r)} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
                      <Text style={s.withdrawText}>TAKE BACK</Text>
                    </TouchableOpacity>
                  )}
                </View>
              ))}
              <Text style={s.fine}>
                A suggestion disappears once the owner answers it. If they said yes, the person will have an invitation.
              </Text>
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
  card: { borderWidth: 1, borderColor: Colors.border, backgroundColor: Colors.cardBg, padding: 14 },
  cardTitle: { fontFamily: Font.label, fontSize: 12, color: Colors.cream, letterSpacing: 1, marginBottom: 6 },
  cardBody: { fontFamily: Font.body, fontSize: 14, color: Colors.mutedText, lineHeight: 21 },
  fine: { fontFamily: Font.body, fontSize: 13, color: Colors.mutedText, lineHeight: 19, marginTop: 10 },
  chip: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12,
    borderWidth: 1, borderColor: Colors.border, backgroundColor: Colors.cardBg,
    paddingHorizontal: 14, paddingVertical: 12, marginBottom: 8,
  },
  chipName: { flex: 1, fontFamily: Font.strong, fontSize: 16, color: Colors.cream },
  withdrawText: { fontFamily: Font.label, fontSize: 12, color: Colors.mutedText, letterSpacing: 1 },
  inputRow: { flexDirection: 'row', gap: 8 },
  handleBox: {
    flex: 1, flexDirection: 'row', alignItems: 'center',
    borderWidth: 1, borderColor: Colors.border, backgroundColor: Colors.cardBg, paddingHorizontal: 14,
  },
  at: { fontFamily: Font.label, fontSize: 16, color: Colors.mutedText, marginRight: 4 },
  handleInput: { flex: 1, paddingVertical: 14, fontFamily: Font.body, fontSize: 16, color: Colors.cream },
  addBtn: { backgroundColor: Colors.rust, paddingHorizontal: 18, justifyContent: 'center', minWidth: 64, alignItems: 'center' },
  addBtnOff: { opacity: 0.4 },
  addBtnText: { fontFamily: Font.label, fontSize: 12, color: Colors.onRust, letterSpacing: 1 },
  errorText: { fontFamily: Font.body, fontSize: 14, color: Colors.rust, marginTop: 8, lineHeight: 20 },
  sendBtn: { backgroundColor: Colors.rust, paddingVertical: 16, alignItems: 'center' },
  sendText: { fontFamily: Font.label, fontSize: 13, color: Colors.onRust, letterSpacing: 1 },
});
