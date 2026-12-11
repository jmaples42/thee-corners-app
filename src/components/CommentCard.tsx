import { REACTIONS, REACTION_ACTIVE_BG, SUIT_NAMES, suitColor } from '../theme/reactions';
import React, { useState } from 'react';
import { View, Text, TextInput, TouchableOpacity, StyleSheet } from 'react-native';
import { Colors } from '../theme/colors';
import { Font } from '../theme/typography';
import Avatar from './Avatar';
import { useProfile } from '../hooks/useProfile';
import { useMe } from '../hooks/useMe';
import {
  ReleaseComment, toggleCommentReaction, deleteReleaseComment, updateReleaseComment,
} from '../firebase/firestore';
import { db } from '../firebase/config';
import { reportContent, reportKey } from '../firebase/reports';
import { useReported } from '../hooks/useReported';
import { useBlocked } from '../hooks/useBlocked';
import { promptReport } from '../utils/reportPrompt';


function timeAgo(ts: number) {
  const d = Date.now() - ts;
  if (d < 3600000) return `${Math.floor(d / 60000)}m ago`;
  if (d < 86400000) return `${Math.floor(d / 3600000)}h ago`;
  return `${Math.floor(d / 86400000)}d ago`;
}

interface Props {
  comment: ReleaseComment;
  currentUid: string;
  releaseId: string;
  releaseLabel?: string;
}

export default function CommentCard({ comment, currentUid, releaseId, releaseLabel }: Props) {
  const [isEditing, setIsEditing] = useState(false);
  const [draft, setDraft] = useState(comment.text);
  const [saving, setSaving] = useState(false);
  const author = useProfile(comment.uid);
  const me = useMe();
  const reported = useReported(currentUid);
  const blocked = useBlocked(currentUid);
  // Always the person's current handle; the one stored on the comment is only a fallback.
  const handle = author?.username ?? comment.username;

  const reactions = comment.reactions ?? {};
  const isMine = comment.uid === currentUid;

  const handleToggleReaction = (emoji: string) => {
    const current = reactions[emoji] ?? [];
    const hasReacted = current.includes(currentUid);
    toggleCommentReaction(releaseId, comment.id, emoji, currentUid, hasReacted);
  };

  const handleSaveEdit = async () => {
    const text = draft.trim();
    if (!text || saving) return;
    setSaving(true);
    try {
      await updateReleaseComment(releaseId, comment.id, text);
      setIsEditing(false);
    } catch (e) {
      console.error('updateReleaseComment failed:', e);
    } finally {
      setSaving(false);
    }
  };

  const handleCancelEdit = () => {
    setDraft(comment.text);
    setIsEditing(false);
  };

  const report = () => promptReport(async reason => {
    await reportContent(db, currentUid, { kind: 'release', parentId: releaseId, targetId: comment.id, authorUid: comment.uid, text: comment.text, reason });
  });

  // A comment you reported is gone from your view.
  if (!isMine && (blocked.has(comment.uid) || reported.has(reportKey('release', releaseId, comment.id)))) return null;

  return (
    <View style={cc.card}>
      {releaseLabel ? <Text style={cc.releaseLabel}>{releaseLabel}</Text> : null}
      <View style={cc.header}>
        <TouchableOpacity
          style={cc.who}
          onPress={() => me?.openPerson(comment.uid, comment.username)}
          disabled={!me}
          accessibilityRole="button"
          accessibilityLabel={`View @${handle}'s profile`}
        >
          <View style={cc.avatar}>
            <Avatar uid={comment.uid} name={handle} avatar={author?.avatar} size={32} />
          </View>
          <View style={cc.headerRight}>
            <Text style={cc.username}>@{handle}</Text>
            <Text style={cc.timestamp}>
              {timeAgo(comment.createdAt)}{comment.editedAt ? ' · edited' : ''}
            </Text>
          </View>
        </TouchableOpacity>
        {!isMine && !!currentUid && (
          <TouchableOpacity onPress={report} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }} accessibilityRole="button" accessibilityLabel={`Report ${handle}'s comment`}>
            <Text style={cc.delete}>Report</Text>
          </TouchableOpacity>
        )}
        {isMine && !isEditing && (
          <View style={cc.ownerActions}>
            <TouchableOpacity onPress={() => setIsEditing(true)} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
              <Text style={cc.edit}>Edit</Text>
            </TouchableOpacity>
            <TouchableOpacity onPress={() => deleteReleaseComment(releaseId, comment.id)} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
              <Text style={cc.delete}>Delete</Text>
            </TouchableOpacity>
          </View>
        )}
      </View>

      {isEditing ? (
        <View style={cc.editBlock}>
          <TextInput
            style={cc.editInput}
            value={draft}
            onChangeText={setDraft}
            multiline
            maxLength={500}
            autoFocus
          />
          <View style={cc.editActions}>
            <TouchableOpacity onPress={handleCancelEdit} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
              <Text style={cc.editCancel}>Cancel</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[cc.editSaveBtn, (!draft.trim() || saving) && cc.editSaveBtnDisabled]}
              onPress={handleSaveEdit}
              disabled={!draft.trim() || saving}
            >
              <Text style={cc.editSaveText}>SAVE</Text>
            </TouchableOpacity>
          </View>
        </View>
      ) : (
        <Text style={cc.text}>{comment.text}</Text>
      )}

      <View style={cc.reactionStrip}>
        {REACTIONS.map(emoji => {
          const uids = reactions[emoji] ?? [];
          const active = uids.includes(currentUid);
          return (
            <TouchableOpacity
              key={emoji}
              style={[cc.reactionBtn, active && cc.reactionBtnActive]}
              onPress={() => handleToggleReaction(emoji)}
              accessibilityRole="button"
              accessibilityLabel={`${SUIT_NAMES[emoji]} ${uids.length}${active ? ', yours' : ''}`}
            >
              <Text style={[cc.reactionEmoji, { color: suitColor(emoji) }]}>{emoji}</Text>
              {uids.length > 0 && <Text style={cc.reactionCount}>{uids.length}</Text>}
            </TouchableOpacity>
          );
        })}
      </View>
    </View>
  );
}

const cc = StyleSheet.create({
  card: { paddingHorizontal: 20, paddingTop: 16 },
  releaseLabel: { fontFamily: Font.label, fontSize: 12, color: Colors.amberText, letterSpacing: 1, marginBottom: 8 },
  header: { flexDirection: 'row', alignItems: 'center', marginBottom: 8 },
  who: { flex: 1, flexDirection: 'row', alignItems: 'center' },
  avatar: { marginRight: 10 },
  headerRight: { flex: 1 },
  username: { fontFamily: Font.label, fontSize: 12, color: Colors.cream },
  timestamp: { fontFamily: Font.label, fontSize: 12, color: Colors.mutedText, marginTop: 1 },
  ownerActions: { flexDirection: 'row', gap: 12 },
  edit: { fontFamily: Font.label, fontSize: 12, color: Colors.amberText, letterSpacing: 1 },
  delete: { fontFamily: Font.label, fontSize: 12, color: Colors.mutedText, letterSpacing: 1 },
  text: { fontFamily: Font.body, fontSize: 16, color: Colors.cream, lineHeight: 24, marginBottom: 10, opacity: 0.92 },
  editBlock: { marginBottom: 10 },
  editInput: {
    borderWidth: 1, borderColor: Colors.rust, backgroundColor: Colors.cardBg,
    paddingHorizontal: 12, paddingVertical: 10, fontFamily: Font.body, fontSize: 16,
    color: Colors.cream, maxHeight: 120, marginBottom: 8,
  },
  editActions: { flexDirection: 'row', justifyContent: 'flex-end', alignItems: 'center', gap: 16 },
  editCancel: { fontFamily: Font.label, fontSize: 12, color: Colors.mutedText, letterSpacing: 1 },
  editSaveBtn: { backgroundColor: Colors.rust, paddingHorizontal: 14, paddingVertical: 8 },
  editSaveBtnDisabled: { opacity: 0.4 },
  editSaveText: { fontFamily: Font.label, fontSize: 12, color: Colors.onRust, letterSpacing: 1 },
  reactionStrip: { flexDirection: 'row', gap: 6, marginBottom: 14 },
  reactionBtn: {
    flexDirection: 'row', alignItems: 'center', gap: 4,
    paddingHorizontal: 8, paddingVertical: 6,
    borderWidth: 1, borderColor: Colors.border, backgroundColor: Colors.cardBg,
  },
  reactionBtnActive: { borderColor: Colors.rust, backgroundColor: REACTION_ACTIVE_BG },
  reactionEmoji: { fontSize: 15 },
  reactionCount: { fontFamily: Font.label, fontSize: 12, color: Colors.mutedText },
});
