import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  View, Text, Image, FlatList, TextInput, TouchableOpacity, Pressable, StyleSheet, SafeAreaView, ScrollView,
  KeyboardAvoidingView, Platform, Alert,
} from 'react-native';
import { Colors } from '../theme/colors';
import { Font } from '../theme/typography';
import { track } from '../analytics/track';
import {
  Corner, Message, TextMessage, TakeAlbum, isTextMessage, subscribeToCornerMessages, createCornerMessage, createCornerPost,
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
import ReplyQuote, { snippetOf, rq } from '../components/ReplyQuote';
import AlbumPickerSheet from '../components/AlbumPickerSheet';
import type { CatalogAlbum } from '../firebase/catalog';
import { messageTime } from '../utils/time';
import { threadRows } from '../utils/thread';
import { useProfile } from '../hooks/useProfile';
import { useMe } from '../hooks/useMe';
import { useMySaves } from '../hooks/useMySaves';
import { postSaveId, saveTake, unsave } from '../firebase/saves';
import { findMusicLink } from '../utils/linkDrop';
import { linkMetaFor } from '../utils/linkMeta';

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

// A message continues the one above it when the same person sent both within a few minutes. A reply never
// does (it starts with a name and time), and neither does a message that follows a thread's replies.
const continuesGroup = (m: Message, older?: { message: Message; reply: boolean }) =>
  !!older && !older.reply && !m.replyToId && older.message.uid === m.uid && m.createdAt - older.message.createdAt < GROUP_GAP_MS;

// A plain chat message: avatar and handle on the first of a group, then just the text.
function TextRow({ message, showHeader, showQuote, currentUid, cornerId, original, originalHidden, canReply, onReply, onJump }: {
  message: TextMessage; showHeader: boolean;
  // A reply sits under the message it answers, so it only repeats a quote when it answers a different one.
  showQuote: boolean; currentUid: string; cornerId: string;
  // The message this one answers (undefined = deleted), whether it's hidden from you, and what tapping does.
  original?: Message; originalHidden?: boolean;
  canReply: boolean; onReply: () => void; onJump: (id: string) => void;
}) {
  const author = useProfile(message.uid);
  const me = useMe();
  const handle = author?.username ?? message.username;
  const open = () => me?.openPerson(message.uid, message.username);
  // Hold a message to report it (your own can't be).
  const report = () => promptReport(async reason => {
    await reportContent(db, currentUid, { kind: 'post', parentId: cornerId, targetId: message.id, authorUid: message.uid, text: message.text, reason });
  }, { subject: 'message' });
  const isMine = message.uid === currentUid;
  // Someone else's take can go in My Saves (saved takes are only ever seen by you).
  const saveId = postSaveId(cornerId, message.id);
  const saved = useMySaves(isMine ? '' : currentUid).ids.has(saveId);
  const toggleSave = () => {
    const done = saved
      ? unsave(currentUid, saveId)
      : saveTake(currentUid, message, cornerId, handle).then(() => track('item_saved', { kind: 'take' }));
    done.catch(() => Alert.alert(saved ? "Couldn't remove it" : "Couldn't save it", 'Check your connection and try again.'));
  };
  const others = !isMine && !!currentUid;
  // Hold a message for what you can do with it: answer it (members), save or report it (not your own).
  const actions = () => {
    Alert.alert('Message', undefined, [
      ...(canReply ? [{ text: 'Reply', onPress: onReply }] : []),
      ...(others ? [{ text: saved ? 'Remove from My Saves' : 'Save', onPress: toggleSave }] : []),
      ...(others ? [{ text: 'Report', style: 'destructive' as const, onPress: report }] : []),
      { text: 'Cancel', style: 'cancel' as const },
    ]);
  };
  return (
    <Pressable
      style={[s.msgRow, showHeader && s.msgRowFirst]}
      onLongPress={canReply || others ? actions : undefined}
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
            <Text style={s.msgTime}>{messageTime(message.createdAt)}</Text>
          </TouchableOpacity>
        ) : null}
        {message.replyToId && showQuote ? <ReplyQuote original={original} hidden={originalHidden} onPress={() => onJump(message.replyToId!)} /> : null}
        <MentionText text={message.text} mentions={message.mentions} style={s.msgText} />
        {saved ? <Text style={s.savedMark}>SAVED</Text> : null}
        {message.album ? (
          <TouchableOpacity
            style={s.takeAlbum}
            activeOpacity={0.75}
            onPress={() => me?.openAlbum({ id: message.album!.id, title: message.album!.title, artist: message.album!.artist, cover: message.album!.cover })}
            disabled={!me}
            accessibilityRole="button"
            accessibilityLabel={`Open ${message.album.title} by ${message.album.artist}`}
          >
            {message.album.cover ? <Image source={{ uri: message.album.cover }} style={s.takeCover} /> : <View style={s.takeCover} />}
            <View style={{ flex: 1 }}>
              <Text style={s.takeTitle} numberOfLines={2}>{message.album.title}</Text>
              <Text style={s.takeArtist} numberOfLines={1}>{message.album.artist}</Text>
            </View>
          </TouchableOpacity>
        ) : null}
      </View>
    </Pressable>
  );
}

// The line above the input while you're answering a message: who, what, and a way to cancel.
function ReplyingTo({ message, onCancel }: { message: Message; onCancel: () => void }) {
  const profile = useProfile(message.uid);
  return (
    <View style={s.replyBar}>
      <View style={{ flex: 1 }}>
        <Text style={rq.who} numberOfLines={1}>Replying to @{profile?.username ?? message.username}</Text>
        <Text style={s.replyBarText} numberOfLines={1}>{snippetOf(message)}</Text>
      </View>
      <TouchableOpacity onPress={onCancel} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }} accessibilityRole="button" accessibilityLabel="Cancel reply">
        <Text style={s.replyBarClose}>✕</Text>
      </TouchableOpacity>
    </View>
  );
}

// The line above the input while you're writing a take: which album, and a way to drop it.
function TakingOn({ album, onCancel }: { album: TakeAlbum; onCancel: () => void }) {
  return (
    <View style={s.replyBar}>
      {album.cover ? <Image source={{ uri: album.cover }} style={s.takeBarCover} /> : null}
      <View style={{ flex: 1 }}>
        <Text style={rq.who} numberOfLines={1}>Your take on</Text>
        <Text style={s.replyBarText} numberOfLines={1}>{album.title} · {album.artist}</Text>
      </View>
      <TouchableOpacity onPress={onCancel} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }} accessibilityRole="button" accessibilityLabel="Remove the album">
        <Text style={s.replyBarClose}>✕</Text>
      </TouchableOpacity>
    </View>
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
  // Every message by id, so a reply can find what it answers (it holds only the id).
  const byId = useMemo(() => new Map(allMessages.map(m => [m.id, m])), [allMessages]);
  // Replies sit under the message they answer (utils/thread.ts), not at the bottom.
  const rows = useMemo(() => threadRows(messages), [messages]);
  const [replyingTo, setReplyingTo] = useState<Message | null>(null);
  const listRef = useRef<FlatList<ReturnType<typeof threadRows<Message>>[number]>>(null);
  const isHidden = (m: Message) => m.uid !== currentUid && (blocked.has(m.uid) || reported.has(reportKey('post', corner.id, m.id)));
  const jumpTo = (id: string) => {
    const index = rows.findIndex(r => r.message.id === id);
    if (index >= 0) listRef.current?.scrollToIndex({ index, viewPosition: 0.5, animated: true });
  };
  const [draft, setDraft] = useState('');
  // A take: the album this message is about (picked from the + menu).
  const [takeAlbum, setTakeAlbum] = useState<TakeAlbum | null>(null);
  const [pickingAlbum, setPickingAlbum] = useState(false);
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
    const replyToId = replyingTo?.id;
    const album = takeAlbum ?? undefined;
    setReplyingTo(null);
    setTakeAlbum(null);
    const putBack = () => {
      setDraft(d => d || text);
      setTakeAlbum(a => a ?? album ?? null);
    };
    // A music link typed or pasted into a message (YouTube, Spotify, Apple Music, Bandcamp, SoundCloud)
    // becomes a drop, with the rest of the message as its note. Replies and takes stay messages.
    const found = !replyToId && !album ? findMusicLink(text) : null;
    if (found) {
      track('post_created', { kind: 'link', from: found.source, via: 'message' });
      linkMetaFor(found.url, found.source)
        .then(linkMeta => createCornerPost(corner.id, {
          cornerId: corner.id, uid: currentUid, username, genres: [], text: found.rest,
          ...(mentions.length ? { mentions } : {}),
          link: found.url, linkMeta, reactions: {}, createdAt: Date.now(),
        }))
        .catch(putBack);
      return;
    }
    track('post_created', { kind: replyToId ? 'reply' : album ? 'album' : 'text' });
    createCornerMessage(corner.id, { uid: currentUid, username, text, mentions, replyToId, album }).catch(putBack);
  };

  // The + button: a link to play, or a take on an album.
  const plus = () => Alert.alert('Add', undefined, [
    { text: 'Drop a link', onPress: onCompose },
    { text: 'Share a take on an album', onPress: () => setPickingAlbum(true) },
    { text: 'Cancel', style: 'cancel' },
  ]);
  const pickAlbum = (a: CatalogAlbum) => {
    setTakeAlbum({ id: a.id, title: a.title, artist: a.artist, ...(a.cover ? { cover: a.cover } : {}) });
    setPickingAlbum(false);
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
          ref={listRef}
          inverted
          data={rows}
          keyExtractor={r => r.message.id}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{ paddingVertical: 12 }}
          onScrollToIndexFailed={info => {
            // Rows not drawn yet: go roughly there, then to the row itself once they exist.
            listRef.current?.scrollToOffset({ offset: info.averageItemLength * info.index, animated: true });
            setTimeout(() => listRef.current?.scrollToIndex({ index: info.index, viewPosition: 0.5, animated: true }), 300);
          }}
          renderItem={({ item: row, index }) => {
            const item = row.message;
            const grouped = continuesGroup(item, rows[index + 1]);
            const original = item.replyToId ? byId.get(item.replyToId) : undefined;
            const content = isTextMessage(item)
              ? <TextRow
                  message={item} showHeader={!grouped} showQuote={!row.reply || item.replyToId !== row.rootId}
                  currentUid={currentUid} cornerId={corner.id}
                  original={original} originalHidden={!!original && isHidden(original)}
                  canReply={isMember} onReply={() => setReplyingTo(item)} onJump={jumpTo}
                />
              : <PostCard post={item} currentUid={currentUid} cornerId={corner.id} hideAuthor={grouped} readOnly={!isMember} onReply={isMember ? () => setReplyingTo(item) : undefined} />;
            return row.reply ? <View style={s.thread}>{content}</View> : content;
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
          {replyingTo ? <ReplyingTo message={replyingTo} onCancel={() => setReplyingTo(null)} /> : null}
          {takeAlbum ? <TakingOn album={takeAlbum} onCancel={() => setTakeAlbum(null)} /> : null}
          <View style={s.inputBar}>
            <TouchableOpacity style={s.dropBtn} onPress={plus} accessibilityLabel="Add a link or a take" hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
              <Text style={s.dropBtnText}>+</Text>
            </TouchableOpacity>
            <TextInput
              style={s.input}
              value={draft}
              onChangeText={setDraft}
              placeholder={takeAlbum ? 'Your take' : replyingTo ? 'Reply' : 'Message'}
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
      <AlbumPickerSheet visible={pickingAlbum} onPick={pickAlbum} onDismiss={() => setPickingAlbum(false)} />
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
  // A reply sits under what it answers, set in with a line down the side.
  thread: { marginLeft: 38, borderLeftWidth: 2, borderLeftColor: Colors.border },
  msgRow: { flexDirection: 'row', paddingHorizontal: 20, paddingVertical: 2 },
  msgRowFirst: { paddingTop: 12 },
  msgGutter: { width: 36, marginRight: 12 },
  msgBody: { flex: 1 },
  msgHead: { flexDirection: 'row', alignItems: 'baseline', gap: 8, marginBottom: 2 },
  msgHandle: { fontFamily: Font.label, fontSize: 13, color: Colors.cream },
  msgTime: { fontFamily: Font.label, fontSize: 12, color: Colors.mutedText },
  msgText: { fontFamily: Font.body, fontSize: 16, lineHeight: 23, color: Colors.cream },
  savedMark: { fontFamily: Font.label, fontSize: 10, color: Colors.rust, letterSpacing: 1, marginTop: 2 },
  replyBar: {
    flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 8,
    borderTopWidth: 1, borderTopColor: Colors.border, backgroundColor: Colors.cardBg,
  },
  takeBarCover: { width: 36, height: 36, backgroundColor: Colors.darkBrown },
  // a take's album: a small card under the words
  takeAlbum: { flexDirection: 'row', alignItems: 'center', gap: 10, alignSelf: 'flex-start', maxWidth: '100%', marginTop: 8, padding: 8, backgroundColor: Colors.cardBg, borderLeftWidth: 2, borderLeftColor: Colors.rust },
  takeCover: { width: 44, height: 44, backgroundColor: Colors.darkBrown },
  takeTitle: { fontFamily: Font.body, fontSize: 15, color: Colors.cream },
  takeArtist: { fontFamily: Font.body, fontSize: 13, color: Colors.mutedText, marginTop: 1 },
  replyBarText: { fontFamily: Font.body, fontSize: 14, color: Colors.mutedText, marginTop: 1 },
  replyBarClose: { fontFamily: Font.label, fontSize: 16, color: Colors.mutedText },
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
