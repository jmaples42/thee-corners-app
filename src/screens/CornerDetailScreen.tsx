import React, { useEffect, useState } from 'react';
import {
  View, Text, FlatList, TextInput, TouchableOpacity, Pressable, StyleSheet, SafeAreaView, ScrollView,
  KeyboardAvoidingView, Platform, Alert,
} from 'react-native';
import { Colors } from '../theme/colors';
import { Font } from '../theme/typography';
import {
  Corner, Message, TextMessage, isTextMessage, subscribeToCornerMessages, createCornerMessage,
  requestToJoin, removeJoinRequest, subscribeToMyJoinRequest,
} from '../firebase/firestore';
import PostCard from '../components/PostCard';
import MentionText from '../components/MentionText';
import { db } from '../firebase/config';
import { reportContent, reportKey } from '../firebase/reports';
import { useReported } from '../hooks/useReported';
import { useBlocked } from '../hooks/useBlocked';
import { promptReport } from '../utils/reportPrompt';
import MentionSuggestions from '../components/MentionSuggestions';
import { Person, mentionedUids } from '../utils/mentions';
import Avatar from '../components/Avatar';
import { useProfile } from '../hooks/useProfile';
import { useMe } from '../hooks/useMe';

// One person in the corner: their avatar and handle, tap to open their profile.
function MemberChip({ uid }: { uid: string }) {
  const profile = useProfile(uid);
  const me = useMe();
  const handle = profile?.username ?? '…';
  return (
    <TouchableOpacity
      style={s.member}
      onPress={() => me?.openPerson(uid, profile?.username)}
      disabled={!me}
      accessibilityRole="button"
      accessibilityLabel={uid === me?.uid ? 'View your profile' : `View @${handle}'s profile`}
    >
      <Avatar uid={uid} name={handle} avatar={profile?.avatar} size={36} />
      <Text style={s.memberName} numberOfLines={1}>{uid === me?.uid ? 'you' : handle}</Text>
    </TouchableOpacity>
  );
}

const GROUP_GAP_MS = 5 * 60 * 1000;

function timeAgo(ts: number) {
  const d = Date.now() - ts;
  if (d < 60000) return 'now';
  if (d < 3600000) return `${Math.floor(d / 60000)}m ago`;
  if (d < 86400000) return `${Math.floor(d / 3600000)}h ago`;
  return `${Math.floor(d / 86400000)}d ago`;
}

// A message continues the previous one's group when the same person sent both within a few minutes.
const continuesGroup = (m: Message, older?: Message) =>
  !!older && older.uid === m.uid && m.createdAt - older.createdAt < GROUP_GAP_MS;

// A plain chat message: avatar and handle on the first of a group, then just the text.
function TextRow({ message, showHeader, currentUid, cornerId }: { message: TextMessage; showHeader: boolean; currentUid: string; cornerId: string }) {
  const author = useProfile(message.uid);
  const me = useMe();
  const handle = author?.username ?? message.username;
  const open = () => me?.openPerson(message.uid, message.username);
  // Hold a message to report it (your own can't be).
  const report = () => promptReport(async reason => {
    await reportContent(db, currentUid, { kind: 'post', parentId: cornerId, targetId: message.id, authorUid: message.uid, text: message.text, reason });
  }, { subject: 'message' });
  return (
    <Pressable
      style={[s.msgRow, showHeader && s.msgRowFirst]}
      onLongPress={message.uid !== currentUid && currentUid ? report : undefined}
      delayLongPress={450}
    >
      <View style={s.msgGutter}>
        {showHeader ? (
          <TouchableOpacity onPress={open} disabled={!me} accessibilityRole="button" accessibilityLabel={`View @${handle}'s profile`}>
            <Avatar uid={message.uid} name={handle} avatar={author?.avatar} size={36} />
          </TouchableOpacity>
        ) : null}
      </View>
      <View style={s.msgBody}>
        {showHeader ? (
          <TouchableOpacity onPress={open} disabled={!me} style={s.msgHead}>
            <Text style={s.msgHandle}>@{handle}</Text>
            <Text style={s.msgTime}>{timeAgo(message.createdAt)}</Text>
          </TouchableOpacity>
        ) : null}
        <MentionText text={message.text} mentions={message.mentions} style={s.msgText} />
      </View>
    </Pressable>
  );
}

interface Props {
  corner: Corner;
  currentUid: string;
  username: string;
  onBack: () => void;
  onCompose: () => void;
  // Only the owner gets this: opens the page for visibility, requests and adding people.
  onManage?: () => void;
  // Members of a private corner (not the owner) get this: suggest someone to the owner.
  onRecommend?: () => void;
}

// A public corner shows its first people; the rest are a count (there's no limit on size).
const MEMBER_CHIPS = 30;

export default function CornerDetailScreen({ corner, currentUid, username, onBack, onCompose, onManage, onRecommend }: Props) {
  const isMember = corner.memberUids.includes(currentUid);
  // Someone reading a public corner asks to join; the owner approves.
  const [requested, setRequested] = useState(false);
  const [asking, setAsking] = useState(false);
  useEffect(() => {
    if (isMember || !currentUid) return;
    return subscribeToMyJoinRequest(corner.id, currentUid, setRequested);
  }, [corner.id, currentUid, isMember]);

  const toggleRequest = async () => {
    setAsking(true);
    try {
      if (requested) await removeJoinRequest(corner.id, currentUid);
      else await requestToJoin(corner.id, currentUid, username);
    } catch (e) {
      console.error(e);
      Alert.alert("Couldn't do that", 'Check your connection and try again.');
    } finally {
      setAsking(false);
    }
  };

  const [allMessages, setMessages] = useState<Message[]>([]);
  // Drops and messages you reported are left out (and so don't break up a person's run of messages).
  const reported = useReported(currentUid);
  const blocked = useBlocked(currentUid);
  const messages = allMessages.filter(m => m.uid === currentUid || (!blocked.has(m.uid) && !reported.has(reportKey('post', corner.id, m.id))));
  const [draft, setDraft] = useState('');
  // People picked from the @ suggestions while typing (only the ones still in the text are tagged).
  const [picked, setPicked] = useState<Person[]>([]);

  useEffect(() => {
    const unsub = subscribeToCornerMessages(corner.id, setMessages);
    return unsub;
  }, [corner.id]);

  const send = () => {
    const text = draft.trim();
    if (!text) return;
    const mentions = mentionedUids(text, picked);
    setDraft('');
    setPicked([]);
    createCornerMessage(corner.id, { uid: currentUid, username, text, mentions }).catch(() => setDraft(d => d || text));
  };

  return (
    <SafeAreaView style={s.container}>
      <View style={s.header}>
        <TouchableOpacity onPress={onBack} style={s.backBtn} hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}>
          <Text style={s.backText}>←</Text>
        </TouchableOpacity>
        <View style={s.headerCenter}>
          <Text style={s.cornerName}>{corner.name}</Text>
          <Text style={s.memberCount}>
            {corner.memberUids.length} {corner.memberUids.length === 1 ? 'member' : 'members'}
            {corner.isPublic ? '  ·  public' : ''}
          </Text>
        </View>
        {onManage ? (
          <TouchableOpacity onPress={onManage} hitSlop={{ top: 12, bottom: 12, left: 12, right: 8 }} accessibilityRole="button" accessibilityLabel="Manage this corner">
            <Text style={s.manageText}>MANAGE</Text>
          </TouchableOpacity>
        ) : onRecommend ? (
          <TouchableOpacity onPress={onRecommend} hitSlop={{ top: 12, bottom: 12, left: 12, right: 8 }} accessibilityRole="button" accessibilityLabel="Recommend someone to the owner">
            <Text style={s.manageText}>RECOMMEND</Text>
          </TouchableOpacity>
        ) : <View style={{ width: 40 }} />}
      </View>

      <View style={s.members}>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.membersInner}>
          {corner.memberUids.slice(0, MEMBER_CHIPS).map(id => <MemberChip key={id} uid={id} />)}
          {corner.memberUids.length > MEMBER_CHIPS && (
            <View style={s.moreMembers}>
              <Text style={s.moreMembersText}>+{corner.memberUids.length - MEMBER_CHIPS}</Text>
            </View>
          )}
        </ScrollView>
      </View>

      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1 }}>
        {/* Newest at the bottom: the list is inverted, so the data stays newest-first and the
            "older" neighbour of an item is the next one in the array. */}
        <FlatList
          inverted
          data={messages}
          keyExtractor={m => m.id}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{ paddingVertical: 12 }}
          renderItem={({ item, index }) => {
            const grouped = continuesGroup(item, messages[index + 1]);
            return isTextMessage(item)
              ? <TextRow message={item} showHeader={!grouped} currentUid={currentUid} cornerId={corner.id} />
              : <PostCard post={item} currentUid={currentUid} cornerId={corner.id} hideAuthor={grouped} readOnly={!isMember} />;
          }}
          ListEmptyComponent={
            <View style={[s.empty, { transform: [{ scaleY: -1 }] }]}>
              <Text style={s.emptyTitle}>Nothing here yet.</Text>
              <Text style={s.emptyBody}>{isMember ? 'Say hello, or drop a link.' : 'Ask to join to start it off.'}</Text>
            </View>
          }
        />

        {isMember ? (
          <>
          <MentionSuggestions
            text={draft}
            memberUids={corner.memberUids}
            selfUid={currentUid}
            onChangeText={setDraft}
            onPick={p => setPicked(list => (list.some(x => x.uid === p.uid) ? list : [...list, p]))}
          />
          <View style={s.inputBar}>
            <TouchableOpacity style={s.dropBtn} onPress={onCompose} accessibilityLabel="Drop a link" hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
              <Text style={s.dropBtnText}>+</Text>
            </TouchableOpacity>
            <TextInput
              style={s.input}
              value={draft}
              onChangeText={setDraft}
              placeholder="Message"
              placeholderTextColor={Colors.mutedText}
              multiline
              maxLength={500}
            />
            <TouchableOpacity onPress={send} disabled={!draft.trim()} accessibilityLabel="Send" hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
              <Text style={[s.sendText, !draft.trim() && s.sendOff]}>SEND</Text>
            </TouchableOpacity>
          </View>
          </>
        ) : (
          <View style={s.joinBar}>
            <Text style={s.joinText}>
              {requested ? 'Asked to join. The owner will see your request.' : 'This corner is public. Ask to join to post and drop.'}
            </Text>
            <TouchableOpacity
              style={[s.joinBtn, requested && s.joinBtnOff]}
              onPress={toggleRequest}
              disabled={asking}
              accessibilityRole="button"
            >
              <Text style={[s.joinBtnText, requested && s.joinBtnTextOff]}>{requested ? 'CANCEL REQUEST' : 'ASK TO JOIN'}</Text>
            </TouchableOpacity>
          </View>
        )}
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
  cornerName: { fontFamily: Font.display, fontSize: 16, color: Colors.cream },
  memberCount: {
    fontFamily: Font.label, fontSize: 12,
    color: Colors.mutedText, letterSpacing: 1, marginTop: 2,
  },
  manageText: { fontFamily: Font.label, fontSize: 12, color: Colors.rust, letterSpacing: 1 },
  moreMembers: { width: 36, height: 36, borderRadius: 18, borderWidth: 1, borderColor: Colors.border, alignItems: 'center', justifyContent: 'center' },
  moreMembersText: { fontFamily: Font.label, fontSize: 12, color: Colors.mutedText },
  joinBar: { padding: 16, borderTopWidth: 1, borderTopColor: Colors.border, backgroundColor: Colors.background, gap: 12 },
  joinText: { fontFamily: Font.body, fontSize: 15, color: Colors.mutedText, lineHeight: 22 },
  joinBtn: { backgroundColor: Colors.rust, paddingVertical: 14, alignItems: 'center' },
  joinBtnOff: { backgroundColor: 'transparent', borderWidth: 1, borderColor: Colors.border },
  joinBtnText: { fontFamily: Font.label, fontSize: 13, color: Colors.onRust, letterSpacing: 1 },
  joinBtnTextOff: { color: Colors.mutedText },
  members: { borderBottomWidth: 1, borderBottomColor: Colors.border },
  membersInner: { paddingHorizontal: 16, paddingVertical: 8, gap: 12 },
  member: { alignItems: 'center', width: 64 },
  memberName: { fontFamily: Font.label, fontSize: 12, color: Colors.mutedText, marginTop: 4, maxWidth: 64 },
  empty: { padding: 48, alignItems: 'center' },
  emptyTitle: { fontFamily: Font.display, fontSize: 20, color: Colors.cream, marginBottom: 8 },
  emptyBody: { fontFamily: Font.body, fontSize: 16, color: Colors.mutedText },
  msgRow: { flexDirection: 'row', paddingHorizontal: 20, paddingVertical: 2 },
  msgRowFirst: { paddingTop: 12 },
  msgGutter: { width: 36, marginRight: 12 },
  msgBody: { flex: 1 },
  msgHead: { flexDirection: 'row', alignItems: 'baseline', gap: 8, marginBottom: 2 },
  msgHandle: { fontFamily: Font.label, fontSize: 13, color: Colors.cream },
  msgTime: { fontFamily: Font.label, fontSize: 12, color: Colors.mutedText },
  msgText: { fontFamily: Font.body, fontSize: 16, lineHeight: 23, color: Colors.cream },
  inputBar: {
    flexDirection: 'row', alignItems: 'flex-end', gap: 12,
    paddingHorizontal: 16, paddingVertical: 10,
    borderTopWidth: 1, borderTopColor: Colors.border, backgroundColor: Colors.background,
  },
  dropBtn: { width: 36, height: 36, backgroundColor: Colors.rust, alignItems: 'center', justifyContent: 'center' },
  dropBtnText: { fontFamily: Font.body, fontSize: 26, color: Colors.onRust, lineHeight: 30 },
  input: {
    flex: 1, maxHeight: 120, minHeight: 36, paddingHorizontal: 12, paddingTop: 8, paddingBottom: 8,
    fontFamily: Font.body, fontSize: 16, color: Colors.cream,
    backgroundColor: Colors.cardBg, borderWidth: 1, borderColor: Colors.border,
  },
  sendText: { fontFamily: Font.label, fontSize: 13, color: Colors.rust, letterSpacing: 1, paddingBottom: 9 },
  sendOff: { color: Colors.mutedText },
});
