import React, { useEffect, useRef, useState } from 'react';
import {
  View, Text, TextInput, TouchableOpacity, StyleSheet, SafeAreaView, ScrollView,
  KeyboardAvoidingView, Platform, ActivityIndicator, Alert, Linking,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Colors } from '../theme/colors';
import { Font } from '../theme/typography';
import { AVATAR_COLORS, AVATAR_EMOJI, avatarColorFor, avatarSymbol } from '../theme/avatar';
import { UserProfile, FavoriteArtist, Corner, Release } from '../firebase/firestore';
import { useMySaves } from '../hooks/useMySaves';
import { unsave } from '../firebase/saves';
import SaveRow, { useOpenSave } from '../components/SaveRow';
import SaveNotices from '../components/SaveNotices';
import { saveToRow } from './MySavesScreen';
import { reportKey } from '../firebase/reports';
import { useReviewsBy } from '../hooks/useReviewsBy';
import { usePersonDrops } from '../hooks/usePersonDrops';
import PostCard from '../components/PostCard';
import MentionedInCard from '../components/MentionedInCard';
import { db } from '../firebase/config';
import {
  updateProfile, ProfilePatch, setFavoriteArtists, addToCollection,
} from '../firebase/profiles';
import { primeProfile, useProfile, useProfiles } from '../hooks/useProfile';
import { personaById } from '../utils/persona';
import Avatar from '../components/Avatar';
import CommentCard from '../components/CommentCard';
import CatalogAlbumReviewCard from '../components/CatalogAlbumReviewCard';
import { reviewTimeline } from '../utils/reviewTimeline';
import { useReported } from '../hooks/useReported';
import { useBlocked } from '../hooks/useBlocked';
import { unblockPerson } from '../firebase/blocks';
import SectionHeader from '../components/SectionHeader';
import FavoriteArtists from '../components/FavoriteArtists';
import CollectionGrid from '../components/CollectionGrid';
import type { AlbumSeed } from './CatalogAlbumScreen';
import MusicSearchModal from '../components/MusicSearchModal';
import { useCollection } from '../hooks/useCollection';
import type { AlbumHit, ArtistHit } from '../utils/musicSearch';
import ChangeHandleScreen from './ChangeHandleScreen';
import DeleteDataModal from '../components/DeleteDataModal';
import type { DeleteMode } from '../firebase/deleteData';
import { PRIVACY_URL, TERMS_URL, SUPPORT_URL } from '../config/legal';

const BIO_MAX = 160;
const RECENT_DROPS = 5;
const RECENT_SAVES = 3;

interface Props {
  profile: UserProfile;
  onBack: () => void;
  onSaved: (p: UserProfile) => void;
  onSignOut: () => void;
  // Open an album's page (cover, label, reviews, add/remove from your collection).
  onOpenAlbum: (album: AlbumSeed) => void;
  // Open a corner's chat (from a mention).
  onOpenCorner: (corner: Corner) => void;
  // Open Taste. Maker. on the page about your taste.
  onOpenTaste: () => void;
  // My Saves in full, and a saved release's page.
  onOpenSaves: () => void;
  onOpenRelease: (release: Release) => void;
  onOpenIntro: () => void;
}

export default function ProfileScreen({ profile, onBack, onSaved, onSignOut, onOpenAlbum, onOpenCorner, onOpenTaste, onOpenIntro, onOpenSaves, onOpenRelease }: Props) {
  // 'handle' opens from view or edit and returns there, so an edit in progress is kept.
  const [mode, setMode] = useState<'view' | 'edit' | 'handle'>('view');
  const handleFrom = useRef<'view' | 'edit'>('view');
  const openHandle = (from: 'view' | 'edit') => { handleFrom.current = from; setMode('handle'); };
  // The cached profile: Taste. Maker. updates your persona there (not in the profile passed in).
  const live = useProfile(profile.uid);

  // Deleting your content or your whole account (done on the server; see functions/deleteUserData.js).
  const [deleting, setDeleting] = useState<DeleteMode | null>(null);
  const lastDeleting = useRef<DeleteMode>('content');
  if (deleting) lastDeleting.current = deleting;
  const afterDelete = (m: DeleteMode) => {
    setDeleting(null);
    if (m === 'account') { onSignOut(); return; }   // the account is gone: leave the signed-in app
    onSaved({ ...profile, bio: undefined, favoriteArtists: undefined });
    Alert.alert('Deleted', 'Everything you made in Corners has been deleted. Your account is still here.');
  };

  // ── What you've done: your drops and your reviews ─────────────────────────
  const uid = profile.uid;
  const { reviews, releases, loading, catalogReviews, albums } = useReviewsBy(uid);
  const reported = useReported(uid);
  const timeline = reviewTimeline(reviews, catalogReviews, reported);
  const { shared: myCorners, drops, mentions: allMentions } = usePersonDrops(uid);
  const blocked = useBlocked(uid);
  const blockedUids = [...blocked];
  const blockedProfiles = useProfiles(blockedUids);
  const blockedList = blockedUids.map(u => ({ uid: u, username: blockedProfiles.find(p => p.uid === u)?.username ?? 'someone' }));
  const mentions = allMentions?.filter(m => !blocked.has(m.uid) && !reported.has(reportKey('post', m.cornerId, m.id)));
  const [showAllMentions, setShowAllMentions] = useState(false);
  const cornerName = (id: string) => myCorners?.find(c => c.id === id)?.name ?? '';
  const [allDrops, setAllDrops] = useState(false);
  // My Saves: the latest few here, the rest a tap away.
  const { saves: allSaves, loaded: savesLoaded } = useMySaves(uid);
  const saves = allSaves.filter(x => !(x.fromUid && blocked.has(x.fromUid)));
  const openSave = useOpenSave(onOpenRelease, onOpenCorner, onOpenAlbum);
  const openCornerById = (id: string) => {
    const corner = myCorners?.find(c => c.id === id);
    if (corner) onOpenCorner(corner);
  };

  // ── Favorites and collection ──────────────────────────────────────────────
  const favorites = profile.favoriteArtists ?? [];
  const collection = useCollection(uid);
  // Which search sheet is open: an artist for a slot, or albums for the collection.
  const [picker, setPicker] = useState<null | { kind: 'artist' } | { kind: 'album' }>(null);
  // The slot being replaced, or null when the next free slot is being filled.
  const replaceSlot = useRef<number | null>(null);

  // What changed on the profile reaches this screen, open posts and headers straight away.
  const commit = (patch: ProfilePatch) => {
    const { phoneNumber, ...publicPart } = profile;
    const next = { ...publicPart, ...patch, updatedAt: Date.now() };
    primeProfile(next);
    onSaved({ ...next, phoneNumber });
    return next;
  };

  const saveFavorites = async (list: FavoriteArtist[]) => {
    try {
      const saved = await setFavoriteArtists(db, uid, list);
      commit({ favoriteArtists: saved });
    } catch {
      Alert.alert('Could not save', 'Check your connection and try again.');
    }
  };

  const onFavoriteSlot = (slot: number) => {
    // Empty slots fill in order, so any empty one adds the next artist.
    if (slot >= favorites.length) { setPicker({ kind: 'artist' }); return; }
    const a = favorites[slot];
    Alert.alert(a.name, undefined, [
      { text: 'Pick a different artist', onPress: () => { replaceSlot.current = slot; setPicker({ kind: 'artist' }); } },
      { text: 'Remove', style: 'destructive', onPress: () => saveFavorites(favorites.filter((_, i) => i !== slot)) },
      { text: 'Cancel', style: 'cancel' },
    ]);
  };

  const pickArtist = (hit: ArtistHit) => {
    const entry: FavoriteArtist = { id: hit.id, name: hit.name, ...(hit.image ? { image: hit.image } : {}) };
    const next = [...favorites];
    const slot = replaceSlot.current;
    if (slot !== null && slot < next.length) next[slot] = entry; else next.push(entry);
    replaceSlot.current = null;
    setPicker(null);
    saveFavorites(next);
  };

  const addAlbum = async (hit: AlbumHit) => {
    try {
      await addToCollection(db, uid, { id: hit.id, title: hit.title, artist: hit.artist, cover: hit.cover });
    } catch (e) {
      Alert.alert('Could not add it', 'Check your connection and try again.');
      throw e;
    }
  };

  // ── Edit draft ────────────────────────────────────────────────────────────
  const [bio, setBio] = useState('');
  const [color, setColor] = useState<string | undefined>(undefined);
  const [emoji, setEmoji] = useState<string | undefined>(undefined);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const startEdit = () => {
    setBio(profile.bio ?? '');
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
      avatar: { ...(color ? { color } : {}), ...(emoji ? { emoji } : {}) },
    };
    try {
      await updateProfile(db, uid, patch);
      commit(patch);
      setMode('view');
    } catch {
      setError('Could not save. Check your connection and try again.');
    } finally {
      setSaving(false);
    }
  };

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
                accessibilityLabel="Use my letters"
                accessibilityState={{ selected: !emoji }}
              >
                <Text style={s.initialCell}>{avatarSymbol(profile.username)}</Text>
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
          </ScrollView>
        </KeyboardAvoidingView>
      </SafeAreaView>
    );
  }

  // ── View mode ─────────────────────────────────────────────────────────────
  const myPersona = personaById(live?.persona ?? profile.persona);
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

        <TouchableOpacity style={s.tasteLink} onPress={onOpenTaste} activeOpacity={0.8} accessibilityRole="button" accessibilityLabel="Your Taste Maker: what you keep picking, and albums you'd probably like">
          <View style={{ flex: 1 }}>
            <Text style={s.tasteLinkKicker}>TASTE. MAKER.</Text>
            <Text style={s.tasteLinkTitle}>{myPersona?.name ?? 'Your Taste Maker'}</Text>
          </View>
          <Ionicons name="chevron-forward" size={18} color={Colors.rust} />
        </TouchableOpacity>

        <SectionHeader label="FAVORITE ARTISTS" />
        <FavoriteArtists artists={favorites} editable onSlotPress={onFavoriteSlot} />
        {favorites.length === 0 ? (
          <Text style={[s.empty, s.favHint]}>Pin the four artists that say the most about you. Tap a square to start.</Text>
        ) : null}

        <SectionHeader label="RECENT DROPS" style={s.sectionGap} />
        {drops === undefined ? null : drops.length === 0 ? (
          <Text style={s.empty}>Nothing dropped yet. Share a link in one of your corners.</Text>
        ) : (
          <View style={s.reviewsList}>
            {(allDrops ? drops : drops.slice(0, RECENT_DROPS)).map(post => (
              <PostCard key={post.id} post={post} currentUid={uid} cornerId={post.cornerId} inCorner={cornerName(post.cornerId)} />
            ))}
            {drops.length > RECENT_DROPS ? (
              <TouchableOpacity onPress={() => setAllDrops(v => !v)} hitSlop={hit} style={s.moreBtn} accessibilityRole="button">
                <Text style={s.moreText}>{allDrops ? 'SHOW LESS' : `SEE ALL ${drops.length}`}</Text>
              </TouchableOpacity>
            ) : null}
          </View>
        )}

        <SectionHeader label="MY SAVES" action={saves.length ? 'SEE ALL' : undefined} onAction={onOpenSaves} style={s.sectionGap} />
        {!savesLoaded ? null : saves.length === 0 ? (
          <Text style={s.empty}>Tap SAVE on a drop, the bookmark on a new release, or hold a take in a Corner, to save it here. Others see the drops and releases you save; your saved takes are only for you.</Text>
        ) : (
          <View>
            {saves.slice(0, RECENT_SAVES).map(x => {
              const row = saveToRow(x);
              return <SaveRow key={x.id} item={row} onPress={() => openSave(row)} onRemove={() => { unsave(uid, x.id).catch(() => {}); }} />;
            })}
            {saves.length > RECENT_SAVES ? (
              <TouchableOpacity onPress={onOpenSaves} hitSlop={hit} style={[s.moreBtn, { marginLeft: 0 }]} accessibilityRole="button">
                <Text style={s.moreText}>SEE ALL {saves.length}</Text>
              </TouchableOpacity>
            ) : null}
          </View>
        )}

        <SectionHeader label="YOUR COLLECTION" action="+ ADD ALBUM" onAction={() => setPicker({ kind: 'album' })} style={s.sectionGap} />
        {collection === undefined ? null : collection.length === 0 ? (
          <Text style={s.empty}>Albums you own, love or keep coming back to. Add as many as you like.</Text>
        ) : (
          <CollectionGrid albums={collection} onPressAlbum={onOpenAlbum} />
        )}

        <Text style={[s.sectionLabel, s.sectionGap]}>YOUR REVIEWS</Text>
        {!loading && timeline.length === 0 ? (
          <Text style={s.empty}>You haven't left a review yet. Open an album from your collection or Discover and say something about it.</Text>
        ) : (
          <View style={s.reviewsList}>
            {timeline.map(item => item.kind === 'album' ? (
              <CatalogAlbumReviewCard key={item.key} review={item.review} album={albums[item.review.albumId]} onOpenAlbum={onOpenAlbum} />
            ) : (
              <CommentCard
                key={item.key}
                comment={item.comment}
                currentUid={uid}
                releaseId={item.comment.releaseId}
                releaseLabel={releases[item.comment.releaseId] ? `${releases[item.comment.releaseId].artist} — ${releases[item.comment.releaseId].title}` : undefined}
              />
            ))}
          </View>
        )}

        <SaveNotices uid={uid} onOpen={openCornerById} style={s.sectionGap} />

        <Text style={[s.sectionLabel, s.sectionGap]}>YOUR MENTIONS</Text>
        {mentions === undefined ? null : mentions.length === 0 ? (
          <Text style={s.empty}>When someone tags you with @{profile.username} in a corner, it shows up here.</Text>
        ) : (
          <View style={s.reviewsList}>
            {(showAllMentions ? mentions : mentions.slice(0, RECENT_DROPS)).map(m => {
              const corner = myCorners?.find(c => c.id === m.cornerId);
              return corner ? (
                <MentionedInCard key={`${m.cornerId}-${m.id}`} message={m} cornerName={corner.name} onOpen={() => onOpenCorner(corner)} />
              ) : null;
            })}
            {mentions.length > RECENT_DROPS ? (
              <TouchableOpacity onPress={() => setShowAllMentions(v => !v)} hitSlop={hit} style={s.moreBtn} accessibilityRole="button">
                <Text style={s.moreText}>{showAllMentions ? 'SHOW LESS' : `SEE ALL ${mentions.length}`}</Text>
              </TouchableOpacity>
            ) : null}
          </View>
        )}

        {blockedList.length > 0 ? (
          <>
            <Text style={[s.sectionLabel, s.settingsLabel]}>BLOCKED PEOPLE</Text>
            <Text style={[s.empty, { marginBottom: 6 }]}>You don't see their drops, messages or reviews. They haven't been told.</Text>
            {blockedList.map(b => (
              <View key={b.uid} style={s.row}>
                <Text style={s.rowKey}>@{b.username}</Text>
                <TouchableOpacity onPress={() => unblockPerson(db, uid, b.uid).catch(() => Alert.alert("Couldn't unblock", 'Check your connection and try again.'))} hitSlop={hit} accessibilityRole="button" accessibilityLabel={`Unblock @${b.username}`}>
                  <Text style={s.linkBtnCenter}>UNBLOCK</Text>
                </TouchableOpacity>
              </View>
            ))}
          </>
        ) : null}

        <Text style={[s.sectionLabel, s.settingsLabel]}>SETTINGS</Text>
        <View style={s.row}>
          <Text style={s.rowKey}>Phone</Text>
          <Text style={s.rowVal}>{profile.phoneNumber || '—'}</Text>
        </View>
        <TouchableOpacity style={s.row} onPress={onOpenIntro} accessibilityRole="button">
          <Text style={s.rowKey}>How Corners works</Text>
          <Ionicons name="chevron-forward" size={16} color={Colors.mutedText} />
        </TouchableOpacity>
        <TouchableOpacity style={s.signOutBtn} onPress={confirmSignOut}>
          <Text style={s.signOutText}>SIGN OUT</Text>
        </TouchableOpacity>

        <Text style={[s.sectionLabel, s.settingsLabel]}>YOUR DATA</Text>
        <Text style={[s.empty, { marginBottom: 10 }]}>What you post, review and collect is yours, and you are responsible for it. You can take it all back at any time.</Text>
        <TouchableOpacity style={s.row} onPress={() => setDeleting('content')} accessibilityRole="button">
          <Text style={s.rowKey}>Delete my content</Text>
          <Text style={s.linkBtnCenter}>DELETE</Text>
        </TouchableOpacity>
        <TouchableOpacity style={s.row} onPress={() => setDeleting('account')} accessibilityRole="button">
          <Text style={s.rowKey}>Delete my account and data</Text>
          <Text style={s.linkBtnCenter}>DELETE</Text>
        </TouchableOpacity>

        <Text style={[s.sectionLabel, s.settingsLabel]}>ABOUT</Text>
        {([['Terms of Service', TERMS_URL], ['Privacy Policy', PRIVACY_URL], ['Support', SUPPORT_URL]] as const).map(([label, url]) => (
          <TouchableOpacity key={label} style={s.row} onPress={() => Linking.openURL(url).catch(() => {})} accessibilityRole="link">
            <Text style={s.rowKey}>{label}</Text>
            <Text style={s.linkBtnCenter}>OPEN</Text>
          </TouchableOpacity>
        ))}
      </ScrollView>

      <DeleteDataModal
        visible={deleting !== null}
        mode={lastDeleting.current}
        handle={profile.username}
        onClose={() => setDeleting(null)}
        onDeleted={afterDelete}
      />

      <MusicSearchModal
        mode="artist"
        visible={picker?.kind === 'artist'}
        onClose={() => { replaceSlot.current = null; setPicker(null); }}
        takenIds={favorites.map(a => a.id)}
        onPick={pickArtist}
      />
      <MusicSearchModal
        mode="album"
        visible={picker?.kind === 'album'}
        onClose={() => setPicker(null)}
        takenIds={(collection ?? []).map(a => a.id)}
        uid={uid}
        onPick={addAlbum}
      />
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

  tasteLink: {
    flexDirection: 'row', alignItems: 'center', backgroundColor: Colors.cardBg, borderWidth: 1, borderColor: Colors.border,
    paddingVertical: 14, paddingHorizontal: 16, marginBottom: 28,
  },
  tasteLinkKicker: { fontFamily: Font.label, fontSize: 11, color: Colors.amberText, letterSpacing: 1 },
  tasteLinkTitle: { fontFamily: Font.display, fontSize: 18, color: Colors.cream, marginTop: 3 },
  nudge: { backgroundColor: Colors.cardBg, borderLeftWidth: 3, borderLeftColor: Colors.rust, padding: 16, marginBottom: 28 },
  nudgeTitle: { fontFamily: Font.display, fontSize: 18, color: Colors.cream, marginBottom: 4 },
  nudgeBody: { fontFamily: Font.body, fontSize: 15, lineHeight: 21, color: Colors.mutedText, marginBottom: 12 },
  nudgeBtn: { alignSelf: 'flex-start', backgroundColor: Colors.rust, paddingVertical: 10, paddingHorizontal: 16 },
  nudgeBtnText: { fontFamily: Font.label, fontSize: 13, color: Colors.onRust, letterSpacing: 1 },

  sectionLabel: { fontFamily: Font.label, fontSize: 12, color: Colors.amberText, letterSpacing: 1, marginBottom: 16 },
  settingsLabel: { marginTop: 36 },
  sectionGap: { marginTop: 32 },
  empty: { fontFamily: Font.body, fontSize: 15, color: Colors.mutedText, lineHeight: 22 },
  favHint: { marginTop: 14 },
  moreBtn: { alignSelf: 'flex-start', marginTop: 14, marginLeft: 20 },
  moreText: { fontFamily: Font.label, fontSize: 12, color: Colors.rust, letterSpacing: 1 },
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
  error: { fontFamily: Font.label, fontSize: 15, color: Colors.rust, marginBottom: 16 },
});
