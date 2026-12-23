import React, { useEffect, useState } from 'react';
import { View, Text, Image, TouchableOpacity, StyleSheet, Linking, Alert } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Colors } from '../theme/colors';
import { Font } from '../theme/typography';
import { Post, toggleReaction } from '../firebase/firestore';
import YouTubeTile from './YouTubeTile';
import BandcampTile from './BandcampTile';
import Avatar from './Avatar';
import MentionText from './MentionText';
import { db } from '../firebase/config';
import { reportContent, reportKey } from '../firebase/reports';
import { useReported } from '../hooks/useReported';
import { useBlocked } from '../hooks/useBlocked';
import { promptReport } from '../utils/reportPrompt';
import { useProfile } from '../hooks/useProfile';
import { useMe } from '../hooks/useMe';
import { parseYouTubeId } from '../utils/youtube';
import { messageTime } from '../utils/time';
import { REACTIONS, REACTION_ACTIVE_BG, SUIT_NAMES, suitColor } from '../theme/reactions';
import { fetchLinkMeta, needsLinkMeta, FetchedMeta } from '../utils/linkMeta';
import { useMySaves } from '../hooks/useMySaves';
import { postSaveId, saveDrop, unsave } from '../firebase/saves';
import { track } from '../analytics/track';


export default function PostCard({
  post, currentUid, cornerId, inCorner, hideAuthor, readOnly, onReply,
}: {
  post: Post;
  currentUid: string;
  cornerId: string;
  // On a profile the author is already known: show which corner this was dropped in instead.
  inCorner?: string;
  // In a thread, a drop straight after the same person's previous message goes without a header.
  hideAuthor?: boolean;
  // Reading a public corner you haven't joined: you can see the reactions but not add yours.
  readOnly?: boolean;
  // In a corner you belong to: start a reply to this drop.
  onReply?: () => void;
}) {
  const reactions = post.reactions;
  const author = useProfile(post.uid);
  const me = useMe();
  // Always the person's current handle; the one stored on the post is only a fallback.
  const handle = author?.username ?? post.username;
  const meta = post.linkMeta;
  const reported = useReported(currentUid);
  const blocked = useBlocked(currentUid);
  const isMine = post.uid === currentUid;
  const videoId = meta.source === 'youtube' ? parseYouTubeId(post.link) : null;
  const isAlbum = meta.source === 'corners' && !!meta.albumId;

  // Older Spotify/Apple Music/SoundCloud/Bandcamp posts were saved with the URL's last segment as the title
  // and no art; look both up now instead of rewriting other people's posts.
  const [fetched, setFetched] = useState<FetchedMeta | null>(null);
  useEffect(() => {
    if (!needsLinkMeta(meta)) return;
    let live = true;
    fetchLinkMeta(post.link, meta.source).then(r => { if (live) setFetched(r); });
    return () => { live = false; };
  }, [post.link]);
  const title = fetched?.title ?? meta.title;
  const thumbnail = meta.thumbnail ?? fetched?.thumbnail;
  const bandcampEmbed = meta.source === 'bandcamp' ? (meta.embed ?? fetched?.embed) : undefined;

  // Save it to My Saves: the main thing to do with a drop, your own included. Others see the drops you
  // save on your profile.
  const saveId = postSaveId(cornerId, post.id);
  const saved = useMySaves(currentUid).ids.has(saveId);
  const [saving, setSaving] = useState(false);
  const toggleSave = async () => {
    if (saving) return;
    setSaving(true);
    try {
      if (saved) await unsave(currentUid, saveId);
      else {
        await saveDrop(currentUid, post, cornerId, handle, title);
        track('item_saved', { kind: 'drop' });
      }
    } catch {
      Alert.alert(saved ? "Couldn't remove it" : "Couldn't save it", 'Check your connection and try again.');
    } finally {
      setSaving(false);
    }
  };

  const handleToggleReaction = (emoji: string) => {
    const current = reactions[emoji] ?? [];
    const hasReacted = current.includes(currentUid);
    toggleReaction(cornerId, post.id, emoji, currentUid, hasReacted);
  };

  const report = () => promptReport(async reason => {
    await reportContent(db, currentUid, {
      kind: 'post', parentId: cornerId, targetId: post.id, authorUid: post.uid,
      text: `${meta.title} — ${post.text}`, reason,
    });
  }, { subject: 'drop' });

  // A drop you reported is gone from your view.
  if (!isMine && (blocked.has(post.uid) || reported.has(reportKey('post', cornerId, post.id)))) return null;

  return (
    <View style={pc.card}>
      {inCorner !== undefined ? (
        <View style={pc.header}>
          <Text style={pc.inCorner} numberOfLines={1}>IN {inCorner.toUpperCase()} · {messageTime(post.createdAt).toUpperCase()}</Text>
        </View>
      ) : hideAuthor ? null : (
        <View style={pc.header}>
          <TouchableOpacity
            style={pc.who}
            onPress={() => me?.openPerson(post.uid, post.username)}
            disabled={!me}
            accessibilityRole="button"
            accessibilityLabel={`View @${handle}'s profile`}
          >
            <View style={pc.avatar}>
              <Avatar uid={post.uid} name={handle} avatar={author?.avatar} size={36} />
            </View>
            <View style={pc.headerRight}>
              <Text style={pc.username}>@{handle}</Text>
              <View style={pc.metaRow}>
                <Text style={pc.timestamp}>{messageTime(post.createdAt)}</Text>
              </View>
            </View>
          </TouchableOpacity>
        </View>
      )}

      {videoId ? (
        <YouTubeTile videoId={videoId} meta={meta} />
      ) : bandcampEmbed ? (
        <BandcampTile embed={bandcampEmbed} title={title} thumbnail={thumbnail} url={post.link} />
      ) : (
        // Opens in the source's own app when it's installed (Spotify, Apple Music, SoundCloud).
        <TouchableOpacity
          style={pc.linkCard}
          activeOpacity={0.75}
          onPress={() => (isAlbum
            ? me?.openAlbum({ id: meta.albumId!, title: meta.title, artist: meta.channel ?? '', cover: meta.thumbnail })
            : Linking.openURL(post.link))}
          accessibilityRole={isAlbum ? 'button' : 'link'}
          accessibilityLabel={isAlbum ? `Open ${title} by ${meta.channel ?? 'unknown artist'}` : `Open ${title} in ${meta.source}`}
        >
          {thumbnail ? (
            <Image source={{ uri: thumbnail }} style={pc.linkArt} />
          ) : (
            <View style={pc.linkArt}>
              <Text style={pc.linkArtText}>{meta.source[0].toUpperCase()}</Text>
            </View>
          )}
          <View style={pc.linkMeta}>
            <Text style={pc.linkTitle} numberOfLines={2}>{title}</Text>
            {isAlbum && !!meta.channel && <Text style={pc.linkArtist} numberOfLines={1}>{meta.channel}</Text>}
          </View>
          {!isAlbum && <Ionicons name="open-outline" size={18} color={Colors.mutedText} style={pc.openIcon} />}
        </TouchableOpacity>
      )}

      {!isMine && !!currentUid ? (
        <TouchableOpacity style={pc.reportBtn} onPress={report} hitSlop={{ top: 8, bottom: 8, left: 12, right: 12 }} accessibilityRole="button" accessibilityLabel={`Report ${handle}'s drop`}>
          <Text style={pc.reportText}>REPORT</Text>
        </TouchableOpacity>
      ) : null}

      {post.text ? <MentionText text={post.text} mentions={post.mentions} style={pc.note} /> : null}

      <View style={pc.reactionStrip}>
        {REACTIONS.map(emoji => {
          const uids = reactions[emoji] ?? [];
          const active = uids.includes(currentUid);
          return (
            <TouchableOpacity
              key={emoji}
              style={[pc.reactionBtn, active && pc.reactionBtnActive]}
              onPress={() => handleToggleReaction(emoji)}
              disabled={readOnly}
              accessibilityRole="button"
              accessibilityLabel={`${SUIT_NAMES[emoji]} ${uids.length}${active ? ', yours' : ''}`}
            >
              <Text style={[pc.reactionEmoji, { color: suitColor(emoji) }]}>{emoji}</Text>
              {uids.length > 0 && (
                <Text style={pc.reactionCount}>{uids.length}</Text>
              )}
            </TouchableOpacity>
          );
        })}
        <View style={{ flex: 1 }} />
        {onReply ? (
          <TouchableOpacity onPress={onReply} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }} accessibilityRole="button" accessibilityLabel={`Reply to ${handle}'s drop`}>
            <Text style={pc.replyText}>REPLY</Text>
          </TouchableOpacity>
        ) : null}
        {currentUid ? (
          <TouchableOpacity
            onPress={toggleSave}
            disabled={saving}
            style={[pc.saveBtn, saved && pc.saveBtnOn, onReply ? { marginLeft: 6 } : undefined]}
            hitSlop={{ top: 8, bottom: 8, left: 6, right: 6 }}
            accessibilityRole="button"
            accessibilityState={{ selected: saved }}
            accessibilityLabel={saved ? 'Saved. Remove from My Saves' : isMine ? 'Save your drop to My Saves' : `Save ${handle}'s drop to My Saves`}
          >
            <Ionicons name={saved ? 'bookmark' : 'bookmark-outline'} size={15} color={saved ? Colors.onRust : Colors.rust} />
            <Text style={[pc.saveText, saved && pc.saveTextOn]}>{saved ? 'SAVED' : 'SAVE'}</Text>
          </TouchableOpacity>
        ) : null}
      </View>

      <View style={pc.divider} />
    </View>
  );
}

const pc = StyleSheet.create({
  card: { paddingHorizontal: 20, paddingTop: 18 },
  header: { marginBottom: 14 },
  who: { flexDirection: 'row', alignItems: 'center' },
  avatar: { marginRight: 12 },
  headerRight: { flex: 1 },
  username: { fontFamily: Font.label, fontSize: 13, color: Colors.cream },
  metaRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 2 },
  inCorner: { fontFamily: Font.label, fontSize: 12, color: Colors.amberText, letterSpacing: 1 },
  timestamp: { fontFamily: Font.label, fontSize: 12, color: Colors.mutedText },
  linkCard: {
    flexDirection: 'row', alignItems: 'center', backgroundColor: Colors.cardBg,
    borderLeftWidth: 2, borderLeftColor: Colors.rust,
    padding: 12, marginBottom: 12,
  },
  linkArt: {
    width: 64, height: 64, backgroundColor: Colors.darkBrown,
    alignItems: 'center', justifyContent: 'center', marginRight: 12,
  },
  linkArtText: { fontFamily: Font.display, fontSize: 22, color: Colors.olive },
  linkMeta: { flex: 1, justifyContent: 'center' },
  linkTitle: { fontFamily: Font.body, fontSize: 16, color: Colors.cream, lineHeight: 23 },
  linkArtist: { fontFamily: Font.body, fontSize: 14, color: Colors.mutedText, marginTop: 2 },
  openIcon: { marginLeft: 10 },
  note: { fontFamily: Font.body, fontSize: 16, color: Colors.cream, lineHeight: 25, marginBottom: 14, opacity: 0.9 },
  // Wraps rather than overflowing on a narrow phone when the reactions have counts.
  reactionStrip: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8, rowGap: 10, marginBottom: 16 },
  saveBtn: {
    flexDirection: 'row', alignItems: 'center', gap: 6,
    paddingHorizontal: 12, paddingVertical: 9, borderWidth: 1, borderColor: Colors.rust,
  },
  saveBtnOn: { backgroundColor: Colors.rust },
  saveText: { fontFamily: Font.label, fontSize: 12, color: Colors.rust, letterSpacing: 1 },
  saveTextOn: { color: Colors.onRust },
  reportBtn: { alignSelf: 'flex-end', marginTop: -4, marginBottom: 10 },
  replyText: { fontFamily: Font.label, fontSize: 12, color: Colors.rust, letterSpacing: 1 },
  reportText: { fontFamily: Font.label, fontSize: 12, color: Colors.mutedText, letterSpacing: 1 },
  reactionBtn: {
    flexDirection: 'row', alignItems: 'center', gap: 4,
    paddingHorizontal: 10, paddingVertical: 8,
    borderWidth: 1, borderColor: Colors.border, backgroundColor: Colors.cardBg,
  },
  reactionBtnActive: { borderColor: Colors.rust, backgroundColor: REACTION_ACTIVE_BG },
  reactionEmoji: { fontSize: 18 },
  reactionCount: { fontFamily: Font.label, fontSize: 12, color: Colors.mutedText },
  divider: { height: 1, backgroundColor: Colors.border },
});
