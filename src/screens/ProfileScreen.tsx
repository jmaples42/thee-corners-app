import React, { useEffect, useRef, useState } from 'react';
import {
  View, Text, TextInput, TouchableOpacity, StyleSheet, SafeAreaView, ScrollView,
  KeyboardAvoidingView, Platform, ActivityIndicator, Alert,
} from 'react-native';
import { Colors } from '../theme/colors';
import { Font } from '../theme/typography';
import { AVATAR_COLORS, AVATAR_EMOJI, avatarColorFor } from '../theme/avatar';
import { ReleaseComment, Release, UserProfile, subscribeToCommentsByUser, getRelease } from '../firebase/firestore';
import { db } from '../firebase/config';
import { updateProfile } from '../firebase/profiles';
import { primeProfile } from '../hooks/useProfile';
import { GENRES, genreLabel } from '../config/genres';
import Avatar from '../components/Avatar';
import CommentCard from '../components/CommentCard';
import ChangeHandleScreen from './ChangeHandleScreen';

const BIO_MAX = 160;
const GENRES_MAX = 12;

interface Props {
  profile: UserProfile;
  onBack: () => void;
  onSaved: (p: UserProfile) => void;
  onSignOut: () => void;
}

export default function ProfileScreen({ profile, onBack, onSaved, onSignOut }: Props) {
  // 'handle' opens from view or edit and returns there, so an edit in progress is kept.
  const [mode, setMode] = useState<'view' | 'edit' | 'handle'>('view');
  const handleFrom = useRef<'view' | 'edit'>('view');
  const openHandle = (from: 'view' | 'edit') => { handleFrom.current = from; setMode('handle'); };

  // ── What you've done: your reviews (more history lands here next) ─────────
  const uid = profile.uid;
  const [reviews, setReviews] = useState<ReleaseComment[]>([]);
  const [releases, setReleases] = useState<Record<string, Release>>({});
  const [loading, setLoading] = useState(true);
  const knownReleaseIds = useRef(new Set<string>());

  useEffect(() => {
    knownReleaseIds.current = new Set();
    setReleases({});
    const unsub = subscribeToCommentsByUser(uid, comments => {
      setReviews(comments);
      setLoading(false);
      const unseenIds = [...new Set(comments.map(c => c.releaseId))]
        .filter(id => !knownReleaseIds.current.has(id));
      if (unseenIds.length === 0) return;
      unseenIds.forEach(id => knownReleaseIds.current.add(id));
      Promise.all(unseenIds.map(id => getRelease(id))).then(fetched => {
        setReleases(prev => {
          const next = { ...prev };
          fetched.forEach(r => { if (r) next[r.id] = r; });
          return next;
        });
      });
    });
    return unsub;
  }, [uid]);

  // ── Edit draft ────────────────────────────────────────────────────────────
  const [bio, setBio] = useState('');
  const [genres, setGenres] = useState<string[]>([]);
  const [color, setColor] = useState<string | undefined>(undefined);
  const [emoji, setEmoji] = useState<string | undefined>(undefined);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const startEdit = () => {
    setBio(profile.bio ?? '');
    setGenres(profile.genres ?? []);
    setColor(profile.avatar?.color);
    setEmoji(profile.avatar?.emoji);
    setError('');
    setMode('edit');
  };

  const save = async () => {
    setSaving(true);
    setError('');
    const patch = {
      bio: bio.trim(),
      genres,
      avatar: { ...(color ? { color } : {}), ...(emoji ? { emoji } : {}) },
    };
    try {
      await updateProfile(db, uid, patch);
      const { phoneNumber, ...publicPart } = profile;
      const next = { ...publicPart, ...patch, updatedAt: Date.now() };
      primeProfile(next);
      onSaved({ ...next, phoneNumber });
      setMode('view');
    } catch {
      setError('Could not save. Check your connection and try again.');
    } finally {
      setSaving(false);
    }
  };

  const toggleGenre = (slug: string) =>
    setGenres(prev => prev.includes(slug) ? prev.filter(g => g !== slug) : prev.length >= GENRES_MAX ? prev : [...prev, slug]);

  const confirmSignOut = () =>
    Alert.alert('Sign out?', 'You can sign back in with your phone number.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Sign out', style: 'destructive', onPress: onSignOut },
    ]);

  // ── Change handle ─────────────────────────────────────────────────────────
  if (mode === 'handle') {
    return (
      <ChangeHandleScreen
        profile={profile}
        onCancel={() => setMode(handleFrom.current)}
        onChanged={p => { onSaved(p); setMode(handleFrom.current); }}
      />
    );
  }

  // ── Edit mode ─────────────────────────────────────────────────────────────
  if (mode === 'edit') {
    const draftAvatar = { ...(color ? { color } : {}), ...(emoji ? { emoji } : {}) };
    return (
      <SafeAreaView style={s.container}>
        <View style={s.topBar}>
          <TouchableOpacity onPress={() => setMode('view')} disabled={saving} hitSlop={hit}>
            <Text style={s.topBtn}>CANCEL</Text>
          </TouchableOpacity>
          <Text style={s.topTitle}>Edit profile</Text>
          <TouchableOpacity onPress={save} disabled={saving} hitSlop={hit}>
            {saving ? <ActivityIndicator color={Colors.rust} /> : <Text style={[s.topBtn, s.topBtnStrong]}>SAVE</Text>}
          </TouchableOpacity>
        </View>

        <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1 }}>
          <ScrollView contentContainerStyle={s.inner} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
            {error ? <Text style={s.error}>{error}</Text> : null}
            <View style={s.editAvatarRow}>
              <Avatar uid={uid} name={profile.username} avatar={draftAvatar} size={72} />
              <View style={{ flex: 1 }}>
                <Text style={s.handleBig}>@{profile.username}</Text>
                <TouchableOpacity onPress={() => openHandle('edit')} hitSlop={hit}>
                  <Text style={s.linkBtn}>CHANGE HANDLE</Text>
                </TouchableOpacity>
              </View>
            </View>

            <Text style={s.label}>ABOUT YOU</Text>
            <TextInput
              style={[s.input, s.bioInput]}
              value={bio}
              onChangeText={setBio}
              placeholder="A line about what you listen to"
              placeholderTextColor={Colors.mutedText}
              maxLength={BIO_MAX}
              multiline
            />
            <Text style={s.counter}>{bio.length}/{BIO_MAX}</Text>

            <Text style={s.label}>AVATAR COLOR</Text>
            <View style={s.swatchRow}>
              {AVATAR_COLORS.map(c => {
                const active = (color ?? avatarColorFor(uid).key) === c.key;
                return (
                  <TouchableOpacity
                    key={c.key}
                    onPress={() => setColor(c.key)}
                    style={[s.swatch, { backgroundColor: c.bg }, active && s.swatchActive]}
                    accessibilityRole="button"
                    accessibilityLabel={`${c.key} color`}
                    accessibilityState={{ selected: active }}
                  />
                );
              })}
            </View>

            <Text style={s.label}>AVATAR</Text>
            <View style={s.emojiGrid}>
              <TouchableOpacity
                onPress={() => setEmoji(undefined)}
                style={[s.emojiCell, !emoji && s.emojiCellActive]}
                accessibilityRole="button"
                accessibilityLabel="Use my initial"
                accessibilityState={{ selected: !emoji }}
              >
                <Text style={s.initialCell}>{profile.username[0]?.toUpperCase()}</Text>
              </TouchableOpacity>
              {AVATAR_EMOJI.map(e => (
                <TouchableOpacity
                  key={e}
                  onPress={() => setEmoji(e)}
                  style={[s.emojiCell, emoji === e && s.emojiCellActive]}
                  accessibilityRole="button"
                  accessibilityLabel={`Use ${e}`}
                  accessibilityState={{ selected: emoji === e }}
                >
                  <Text style={s.emojiText} maxFontSizeMultiplier={1}>{e}</Text>
                </TouchableOpacity>
              ))}
            </View>

            <Text style={s.label}>YOUR SOUNDS</Text>
            <View style={s.chipRow}>
              {GENRES.map(g => {
                const on = genres.includes(g.slug);
                return (
                  <TouchableOpacity
                    key={g.slug}
                    onPress={() => toggleGenre(g.slug)}
                    style={[s.chip, on && s.chipOn]}
                    accessibilityRole="button"
                    accessibilityState={{ selected: on }}
                  >
                    <Text style={[s.chipText, on && s.chipTextOn]}>{g.label}</Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          </ScrollView>
        </KeyboardAvoidingView>
      </SafeAreaView>
    );
  }

  // ── View mode ─────────────────────────────────────────────────────────────
  const incomplete = !profile.bio;
  return (
    <SafeAreaView style={s.container}>
      <View style={s.topBar}>
        <TouchableOpacity onPress={onBack} hitSlop={hit} accessibilityLabel="Back">
          <Text style={s.backText}>←</Text>
        </TouchableOpacity>
        <Text style={s.topTitle}>You</Text>
        <TouchableOpacity onPress={startEdit} hitSlop={hit}>
          <Text style={[s.topBtn, s.topBtnStrong]}>EDIT</Text>
        </TouchableOpacity>
      </View>

      <ScrollView contentContainerStyle={s.inner} showsVerticalScrollIndicator={false}>
        <View style={s.hero}>
          <Avatar uid={uid} name={profile.username} avatar={profile.avatar} size={96} />
          <Text style={s.name}>@{profile.username}</Text>
          <TouchableOpacity onPress={() => openHandle('view')} hitSlop={hit}>
            <Text style={s.linkBtnCenter}>CHANGE HANDLE</Text>
          </TouchableOpacity>
          {profile.bio ? <Text style={s.bio}>{profile.bio}</Text> : null}
          {profile.genres?.length ? (
            <View style={s.pillRow}>
              {profile.genres.map(g => (
                <View key={g} style={s.pill}><Text style={s.pillText}>{genreLabel(g).toUpperCase()}</Text></View>
              ))}
            </View>
          ) : null}
        </View>

        {incomplete ? (
          <View style={s.nudge}>
            <Text style={s.nudgeTitle}>Tell people who you are.</Text>
            <Text style={s.nudgeBody}>Add a line about you. People see it when they tap your avatar.</Text>
            <TouchableOpacity style={s.nudgeBtn} onPress={startEdit}>
              <Text style={s.nudgeBtnText}>ADD A LINE</Text>
            </TouchableOpacity>
          </View>
        ) : null}

        <Text style={s.sectionLabel}>YOUR REVIEWS</Text>
        {!loading && reviews.length === 0 ? (
          <Text style={s.empty}>You haven't left a review yet. Say something about a release in Discover.</Text>
        ) : (
          <View style={s.reviewsList}>
            {reviews.map(comment => {
              const release = releases[comment.releaseId];
              return (
                <CommentCard
                  key={comment.id}
                  comment={comment}
                  currentUid={uid}
                  releaseId={comment.releaseId}
                  releaseLabel={release ? `${release.artist} — ${release.title}` : undefined}
                />
              );
            })}
          </View>
        )}

        <Text style={[s.sectionLabel, s.settingsLabel]}>SETTINGS</Text>
        <View style={s.row}>
          <Text style={s.rowKey}>Phone</Text>
          <Text style={s.rowVal}>{profile.phoneNumber || '—'}</Text>
        </View>
        <TouchableOpacity style={s.signOutBtn} onPress={confirmSignOut}>
          <Text style={s.signOutText}>SIGN OUT</Text>
        </TouchableOpacity>
      </ScrollView>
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
  backText: { fontSize: 22, color: Colors.cream },
  topTitle: { fontFamily: Font.display, fontSize: 16, color: Colors.cream },
  topBtn: { fontFamily: Font.label, fontSize: 14, color: Colors.mutedText, letterSpacing: 1 },
  topBtnStrong: { color: Colors.rust },
  inner: { paddingHorizontal: 20, paddingTop: 24, paddingBottom: 48 },

  hero: { alignItems: 'center', marginBottom: 28 },
  name: { fontFamily: Font.display, fontSize: 28, color: Colors.cream, marginTop: 16, textAlign: 'center' },
  linkBtnCenter: { fontFamily: Font.label, fontSize: 13, color: Colors.rust, letterSpacing: 1, marginTop: 6 },
  linkBtn: { fontFamily: Font.label, fontSize: 13, color: Colors.rust, letterSpacing: 1, marginTop: 6 },
  bio: { fontFamily: Font.body, fontSize: 16, lineHeight: 23, color: Colors.cream, marginTop: 14, textAlign: 'center' },
  pillRow: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 6, marginTop: 16 },
  pill: { borderWidth: 1, borderColor: Colors.olive, paddingHorizontal: 8, paddingVertical: 3 },
  pillText: { fontFamily: Font.label, fontSize: 12, color: Colors.olive, letterSpacing: 1 },

  nudge: { backgroundColor: Colors.cardBg, borderLeftWidth: 3, borderLeftColor: Colors.rust, padding: 16, marginBottom: 28 },
  nudgeTitle: { fontFamily: Font.display, fontSize: 18, color: Colors.cream, marginBottom: 4 },
  nudgeBody: { fontFamily: Font.body, fontSize: 15, lineHeight: 21, color: Colors.mutedText, marginBottom: 12 },
  nudgeBtn: { alignSelf: 'flex-start', backgroundColor: Colors.rust, paddingVertical: 10, paddingHorizontal: 16 },
  nudgeBtnText: { fontFamily: Font.label, fontSize: 13, color: Colors.onRust, letterSpacing: 1 },

  sectionLabel: { fontFamily: Font.label, fontSize: 12, color: Colors.amberText, letterSpacing: 1, marginBottom: 16 },
  settingsLabel: { marginTop: 36 },
  empty: { fontFamily: Font.body, fontSize: 15, color: Colors.mutedText, lineHeight: 22 },
  reviewsList: { marginHorizontal: -20 },
  row: {
    flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 14,
    borderTopWidth: 1, borderBottomWidth: 1, borderColor: Colors.border, marginBottom: 16,
  },
  rowKey: { fontFamily: Font.label, fontSize: 15, color: Colors.cream },
  rowVal: { fontFamily: Font.body, fontSize: 15, color: Colors.mutedText },
  signOutBtn: { borderWidth: 1, borderColor: Colors.border, paddingVertical: 16, alignItems: 'center' },
  signOutText: { fontFamily: Font.label, fontSize: 14, color: Colors.rust, letterSpacing: 1 },

  // edit
  editAvatarRow: { flexDirection: 'row', alignItems: 'center', gap: 16, marginBottom: 28 },
  handleBig: { fontFamily: Font.display, fontSize: 22, color: Colors.cream },
  label: { fontFamily: Font.label, fontSize: 12, color: Colors.amberText, letterSpacing: 1, marginBottom: 8, marginTop: 8 },
  input: {
    fontFamily: Font.body, fontSize: 17, color: Colors.cream, backgroundColor: Colors.cardBg,
    borderWidth: 1, borderColor: Colors.border, paddingHorizontal: 14, paddingVertical: 12, marginBottom: 12,
  },
  bioInput: { minHeight: 96, textAlignVertical: 'top', marginBottom: 4 },
  counter: { fontFamily: Font.body, fontSize: 13, color: Colors.mutedText, textAlign: 'right', marginBottom: 12 },
  swatchRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 16 },
  swatch: { width: 36, height: 36, borderWidth: 2, borderColor: 'transparent' },
  swatchActive: { borderColor: Colors.cream },
  emojiGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 16 },
  emojiCell: {
    width: 48, height: 48, alignItems: 'center', justifyContent: 'center',
    backgroundColor: Colors.cardBg, borderWidth: 2, borderColor: Colors.border,
  },
  emojiCellActive: { borderColor: Colors.rust },
  emojiText: { fontSize: 26 },
  initialCell: { fontFamily: Font.display, fontSize: 22, color: Colors.cream },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 12 },
  chip: { borderWidth: 1, borderColor: Colors.border, paddingHorizontal: 14, paddingVertical: 10 },
  chipOn: { backgroundColor: Colors.cream, borderColor: Colors.cream },
  chipText: { fontFamily: Font.label, fontSize: 14, color: Colors.cream },
  chipTextOn: { color: Colors.background },
  error: { fontFamily: Font.label, fontSize: 15, color: Colors.rust, marginBottom: 16 },
});
