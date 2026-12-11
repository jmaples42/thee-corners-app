import React, { useEffect, useRef, useState } from 'react';
import {
  View, Text, Image, ScrollView, TextInput, TouchableOpacity, StyleSheet, SafeAreaView, ActivityIndicator, Alert,
  KeyboardAvoidingView, Platform,
} from 'react-native';
import { Colors } from '../theme/colors';
import { Font } from '../theme/typography';
import { db } from '../firebase/config';
import {
  CatalogAlbum, CatalogReview, REVIEW_MAX, cleanReview, loadCatalog, subscribeToCatalogReviews,
  createCatalogReview, updateCatalogReview, deleteCatalogReview, toggleCatalogReviewReaction,
} from '../firebase/catalog';
import { reportContent, reportKey } from '../firebase/reports';
import { useReported } from '../hooks/useReported';
import { useBlocked } from '../hooks/useBlocked';
import { promptReport } from '../utils/reportPrompt';
import ReactionStrip from '../components/ReactionStrip';
import { addToCollection, removeFromCollection } from '../firebase/profiles';
import { useCollection } from '../hooks/useCollection';
import { useProfile } from '../hooks/useProfile';

// What the page is opened with: enough to draw straight away. Anything in Corners' catalog under
// the same id (year, label, lists) is filled in once it loads.
export interface AlbumSeed {
  id: string;
  title: string;
  artist: string;
  cover?: string;
}

interface Props {
  album: AlbumSeed;
  uid: string;
  // Your handle, shown on a review you write.
  username: string;
  onBack: () => void;
  // "Drop to a corner": hands the album to the app, which asks which corner and opens the composer.
  onDrop?: (album: AlbumSeed) => void;
}

const when = (ms: number) => new Date(ms).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });

// A release page for an album in the catalog: cover, title, artist, label, and what Corners
// people have said about it (one review each, which you can write, edit or delete). Also where
// you add it to (or take it out of) your collection.
export default function CatalogAlbumScreen({ album, uid, username, onBack, onDrop }: Props) {
  const [full, setFull] = useState<CatalogAlbum | null>(null);
  const [reviews, setReviews] = useState<CatalogReview[] | undefined>(undefined);
  const [pending, setPending] = useState(false);
  const [writing, setWriting] = useState(false);
  const [draft, setDraft] = useState('');
  const [posting, setPosting] = useState(false);
  // The composer sits far down the page, so opening it scrolls it into view above the keyboard.
  const scroller = useRef<ScrollView>(null);
  const composerY = useRef(0);
  const wantScroll = useRef(false);
  const collection = useCollection(uid);
  const owned = (collection ?? []).some(a => a.id === album.id);
  // Reviews you reported stay out of sight.
  const reported = useReported(uid);
  const blocked = useBlocked(uid);

  useEffect(() => {
    let live = true;
    loadCatalog(db).then(c => { if (live) setFull(c.find(a => a.id === album.id) ?? null); }).catch(() => {});
    return () => { live = false; };
  }, [album.id]);

  useEffect(() => {
    setReviews(undefined);
    return subscribeToCatalogReviews(db, album.id, setReviews, () => setReviews([]));
  }, [album.id]);

  const title = full?.title ?? album.title;
  const artist = full?.artist ?? album.artist;
  const cover = full?.cover ?? album.cover;

  const toggle = async () => {
    if (pending || collection === undefined) return;
    const act = async () => {
      setPending(true);
      try {
        if (owned) await removeFromCollection(db, uid, album.id);
        else await addToCollection(db, uid, { id: album.id, title, artist, cover });
      } catch {
        Alert.alert("Couldn't update your collection", 'Check your connection and try again.');
      } finally {
        setPending(false);
      }
    };
    if (!owned) return act();
    Alert.alert(title, `${artist}\n\nRemove it from your collection?`, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Remove', style: 'destructive', onPress: act },
    ]);
  };

  // Reviews can only be written on albums that are in the catalog (the rules insist), so an album
  // that came from elsewhere shows reviews but no writing.
  const mine = (reviews ?? []).find(r => r.uid === uid);
  const others = (reviews ?? []).filter(r => r.uid !== uid);
  const canWrite = full !== null && reviews !== undefined;

  const startWriting = () => {
    setDraft(mine?.text ?? '');
    wantScroll.current = true;
    setWriting(true);
  };
  const post = async () => {
    const text = cleanReview(draft);
    if (!text || posting) return;
    setPosting(true);
    try {
      if (mine) await updateCatalogReview(db, album.id, uid, text);
      else await createCatalogReview(db, album.id, uid, username, text);
      setWriting(false);
      setDraft('');
    } catch {
      Alert.alert("Couldn't post your review", 'Check your connection and try again.');
    } finally {
      setPosting(false);
    }
  };
  const removeMine = () =>
    Alert.alert('Delete your review?', 'This can\'t be undone.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete', style: 'destructive',
        onPress: () => deleteCatalogReview(db, album.id, uid).catch(() =>
          Alert.alert("Couldn't delete it", 'Check your connection and try again.')),
      },
    ]);

  const facts = [full?.year ? String(full.year) : null, full?.label ?? null].filter(Boolean) as string[];
  // The first three genres the album is filed under (the catalog may carry more).
  const genres = (full?.genres ?? []).slice(0, 3);

  return (
    <SafeAreaView style={s.container}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1 }}>
      <View style={s.header}>
        <TouchableOpacity onPress={onBack} style={s.backBtn} hitSlop={hit} accessibilityRole="button" accessibilityLabel="Back">
          <Text style={s.backText}>←</Text>
        </TouchableOpacity>
        <View style={s.headerCenter}>
          <Text style={s.headerTitle} numberOfLines={1}>{title}</Text>
          <Text style={s.headerArtist} numberOfLines={1}>{artist}</Text>
        </View>
        <View style={s.backBtn} />
      </View>

      <ScrollView ref={scroller} contentContainerStyle={s.body} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
        <View style={s.art}>
          {cover ? <Image source={{ uri: cover }} style={s.artImage} /> : <Text style={s.noCover} numberOfLines={4}>{title}</Text>}
        </View>

        <Text style={s.title}>{title}</Text>
        <Text style={s.artist}>{artist}</Text>
        {facts.length > 0 ? <Text style={s.facts}>{facts.join('  ·  ')}</Text> : null}
        {genres.length > 0 ? <Text style={s.genres} accessibilityLabel={`Genres: ${genres.join(', ')}`}>{genres.join('  ·  ')}</Text> : null}

        {(full?.lists ?? []).length > 0 ? (
          <View style={s.tagRow}>
            {(full?.lists ?? []).map(l => (
              <View style={s.tag} key={`${l.name}-${l.rank ?? ''}`}>
                <Text style={s.tagText} numberOfLines={1}>{l.name.toUpperCase()}{l.rank ? ` · #${l.rank}` : ''}</Text>
              </View>
            ))}
          </View>
        ) : null}

        <TouchableOpacity
          style={[s.collectBtn, owned && s.collectBtnOn, (pending || collection === undefined) && { opacity: 0.5 }]}
          onPress={toggle}
          disabled={pending || collection === undefined}
          accessibilityRole="button"
        >
          <Text style={[s.collectText, owned && s.collectTextOn]}>{owned ? '✓ IN YOUR COLLECTION' : '+ ADD TO MY COLLECTION'}</Text>
        </TouchableOpacity>

        {onDrop ? (
          <TouchableOpacity
            style={s.dropBtn}
            onPress={() => onDrop({ id: album.id, title, artist, cover })}
            accessibilityRole="button"
          >
            <Text style={s.collectText}>DROP TO A CORNER</Text>
          </TouchableOpacity>
        ) : null}

        <View style={s.divider} />
        <Text style={s.sectionLabel}>REVIEWS</Text>

        {canWrite && !writing && !mine ? (
          <TouchableOpacity style={s.writeBtn} onPress={startWriting} accessibilityRole="button">
            <Text style={s.writeText}>WRITE A REVIEW</Text>
          </TouchableOpacity>
        ) : null}

        {writing ? (
          <View style={s.composer} onLayout={e => {
            composerY.current = e.nativeEvent.layout.y;
            if (!wantScroll.current) return;
            wantScroll.current = false;
            // Once the keyboard has shrunk the page, bring the box to the top of what's left.
            setTimeout(() => scroller.current?.scrollTo({ y: Math.max(0, composerY.current - 16), animated: true }), 400);
          }}>
            <TextInput
              style={s.input}
              value={draft}
              onChangeText={setDraft}
              placeholder="What did you think?"
              placeholderTextColor={Colors.mutedText}
              multiline
              autoFocus
              maxLength={REVIEW_MAX}
              accessibilityLabel="Your review"
            />
            <View style={s.composerRow}>
              <Text style={s.count}>{draft.length}/{REVIEW_MAX}</Text>
              <View style={{ flex: 1 }} />
              <TouchableOpacity onPress={() => { setWriting(false); setDraft(''); }} hitSlop={hit} accessibilityRole="button">
                <Text style={s.cancelText}>CANCEL</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[s.postBtn, (!cleanReview(draft) || posting) && { opacity: 0.4 }]}
                onPress={post}
                disabled={!cleanReview(draft) || posting}
                accessibilityRole="button"
              >
                <Text style={s.postText}>{mine ? 'SAVE' : 'POST'}</Text>
              </TouchableOpacity>
            </View>
          </View>
        ) : null}

        {mine && !writing ? <ReviewRow review={mine} albumId={album.id} uid={uid} you onEdit={startWriting} onDelete={removeMine} /> : null}

        {reviews === undefined ? (
          <ActivityIndicator color={Colors.amber} style={{ marginTop: 16 }} />
        ) : reviews.length === 0 && !writing ? (
          <Text style={s.empty}>No reviews yet.</Text>
        ) : (
          others.filter(r => !blocked.has(r.id) && !reported.has(reportKey('album', album.id, r.id))).map(r => <ReviewRow key={r.id} review={r} albumId={album.id} uid={uid} />)
        )}
      </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

// One review. The handle is read live, so a changed handle shows up here too.
function ReviewRow({ review, albumId, uid, you, onEdit, onDelete }: {
  review: CatalogReview; albumId: string; uid: string; you?: boolean; onEdit?: () => void; onDelete?: () => void;
}) {
  const profile = useProfile(review.uid);
  const name = profile?.username ?? review.username;
  const report = () => promptReport(async reason => {
    await reportContent(db, uid, { kind: 'album', parentId: albumId, targetId: review.id, authorUid: review.uid, text: review.text, reason });
  });
  return (
    <View style={s.review}>
      <Text style={s.reviewUser}>
        {name}{you ? '  (you)' : ''}
        <Text style={s.reviewDate}>  ·  {when(review.createdAt)}{review.editedAt ? '  ·  edited' : ''}</Text>
      </Text>
      <Text style={s.reviewText}>{review.text}</Text>
      <ReactionStrip
        reactions={review.reactions ?? {}}
        currentUid={uid}
        onToggle={(emoji, has) => { toggleCatalogReviewReaction(db, albumId, review.id, emoji, uid, has).catch(() => {}); }}
      />
      {you ? (
        <View style={s.reviewActions}>
          <TouchableOpacity onPress={onEdit} hitSlop={hit} accessibilityRole="button"><Text style={s.actionText}>EDIT</Text></TouchableOpacity>
          <TouchableOpacity onPress={onDelete} hitSlop={hit} accessibilityRole="button"><Text style={s.actionText}>DELETE</Text></TouchableOpacity>
        </View>
      ) : (
        <View style={s.reviewActions}>
          <TouchableOpacity onPress={report} hitSlop={hit} accessibilityRole="button" accessibilityLabel={`Report ${name}'s review`}>
            <Text style={s.reportText}>REPORT</Text>
          </TouchableOpacity>
        </View>
      )}
    </View>
  );
}

const hit = { top: 12, bottom: 12, left: 12, right: 12 };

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
  headerTitle: { fontFamily: Font.display, fontSize: 16, color: Colors.cream },
  headerArtist: { fontFamily: Font.label, fontSize: 12, color: Colors.mutedText, letterSpacing: 1, marginTop: 2 },
  body: { paddingHorizontal: 20, paddingTop: 18, paddingBottom: 60 },
  art: { width: '100%', aspectRatio: 1, backgroundColor: Colors.darkBrown, marginBottom: 16, justifyContent: 'center' },
  artImage: { width: '100%', height: '100%' },
  noCover: { fontFamily: Font.display, fontSize: 22, color: Colors.mutedText, padding: 20 },
  title: { fontFamily: Font.display, fontSize: 24, lineHeight: 30, color: Colors.cream },
  artist: { fontFamily: Font.body, fontSize: 17, color: Colors.cream, opacity: 0.85, marginTop: 2 },
  facts: { fontFamily: Font.label, fontSize: 12, color: Colors.mutedText, letterSpacing: 1, marginTop: 8 },
  genres: { fontFamily: Font.body, fontSize: 14, color: Colors.mutedText, marginTop: 6, lineHeight: 20 },
  tagRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 12 },
  tag: { borderWidth: 1, borderColor: Colors.olive, paddingHorizontal: 6, paddingVertical: 2, maxWidth: '100%' },
  tagText: { fontFamily: Font.label, fontSize: 12, color: Colors.olive, letterSpacing: 1 },
  collectBtn: { alignSelf: 'flex-start', borderWidth: 1, borderColor: Colors.rust, paddingHorizontal: 14, paddingVertical: 10, marginTop: 18 },
  dropBtn: { alignSelf: 'flex-start', borderWidth: 1, borderColor: Colors.border, paddingHorizontal: 14, paddingVertical: 10, marginTop: 10 },
  reportText: { fontFamily: Font.label, fontSize: 12, color: Colors.mutedText, letterSpacing: 1 },
  collectBtnOn: { backgroundColor: Colors.rust },
  collectText: { fontFamily: Font.label, fontSize: 12, color: Colors.rust, letterSpacing: 1 },
  collectTextOn: { color: Colors.onRust },
  divider: { height: 1, backgroundColor: Colors.border, marginTop: 24 },
  sectionLabel: { fontFamily: Font.label, fontSize: 12, color: Colors.amberText, letterSpacing: 1, marginTop: 18 },
  empty: { fontFamily: Font.body, fontSize: 15, color: Colors.mutedText, marginTop: 12 },
  writeBtn: { alignSelf: 'flex-start', backgroundColor: Colors.rust, paddingHorizontal: 14, paddingVertical: 10, marginTop: 12 },
  writeText: { fontFamily: Font.label, fontSize: 12, color: Colors.onRust, letterSpacing: 1 },
  composer: { marginTop: 12 },
  input: {
    borderWidth: 1, borderColor: Colors.border, backgroundColor: Colors.cardBg, color: Colors.cream,
    fontFamily: Font.body, fontSize: 16, lineHeight: 22, paddingHorizontal: 12, paddingVertical: 10,
    minHeight: 120, maxHeight: 260, textAlignVertical: 'top',
  },
  composerRow: { flexDirection: 'row', alignItems: 'center', gap: 18, marginTop: 10 },
  count: { fontFamily: Font.label, fontSize: 12, color: Colors.mutedText, letterSpacing: 1 },
  cancelText: { fontFamily: Font.label, fontSize: 12, color: Colors.mutedText, letterSpacing: 1 },
  postBtn: { backgroundColor: Colors.rust, paddingHorizontal: 16, paddingVertical: 10 },
  postText: { fontFamily: Font.label, fontSize: 12, color: Colors.onRust, letterSpacing: 1 },
  reviewActions: { flexDirection: 'row', gap: 18, marginTop: 10 },
  actionText: { fontFamily: Font.label, fontSize: 12, color: Colors.rust, letterSpacing: 1 },
  review: { backgroundColor: Colors.cardBg, borderLeftWidth: 2, borderLeftColor: Colors.rust, padding: 14, marginTop: 12 },
  reviewUser: { fontFamily: Font.label, fontSize: 12, color: Colors.cream },
  reviewDate: { color: Colors.mutedText },
  reviewText: { fontFamily: Font.body, fontSize: 16, color: Colors.cream, lineHeight: 24, opacity: 0.92, marginTop: 6 },
});
