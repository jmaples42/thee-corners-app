import React, { useEffect, useState } from 'react';
import {
  View, Text, Image, ScrollView, TouchableOpacity, StyleSheet, SafeAreaView, ActivityIndicator, Alert,
} from 'react-native';
import { Colors } from '../theme/colors';
import { Font } from '../theme/typography';
import { db } from '../firebase/config';
import { CatalogAlbum, CatalogReview, loadCatalog, subscribeToCatalogReviews } from '../firebase/catalog';
import { addToCollection, removeFromCollection } from '../firebase/profiles';
import { useCollection } from '../hooks/useCollection';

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
  onBack: () => void;
}

const when = (ms: number) => new Date(ms).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });

// A release page for an album in the catalog: cover, title, artist, label, and what Corners
// people have said about it. Also where you add it to (or take it out of) your collection.
export default function CatalogAlbumScreen({ album, uid, onBack }: Props) {
  const [full, setFull] = useState<CatalogAlbum | null>(null);
  const [reviews, setReviews] = useState<CatalogReview[] | undefined>(undefined);
  const [pending, setPending] = useState(false);
  const collection = useCollection(uid);
  const owned = (collection ?? []).some(a => a.id === album.id);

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

  const facts = [full?.year ? String(full.year) : null, full?.label ?? null].filter(Boolean) as string[];

  return (
    <SafeAreaView style={s.container}>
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

      <ScrollView contentContainerStyle={s.body} showsVerticalScrollIndicator={false}>
        <View style={s.art}>
          {cover ? <Image source={{ uri: cover }} style={s.artImage} /> : <Text style={s.noCover} numberOfLines={4}>{title}</Text>}
        </View>

        <Text style={s.title}>{title}</Text>
        <Text style={s.artist}>{artist}</Text>
        {facts.length > 0 ? <Text style={s.facts}>{facts.join('  ·  ')}</Text> : null}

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

        <View style={s.divider} />
        <Text style={s.sectionLabel}>REVIEWS</Text>
        {reviews === undefined ? (
          <ActivityIndicator color={Colors.amber} style={{ marginTop: 16 }} />
        ) : reviews.length === 0 ? (
          <Text style={s.empty}>No reviews yet.</Text>
        ) : (
          reviews.map(r => (
            <View key={r.id} style={s.review}>
              <Text style={s.reviewUser}>{r.username}<Text style={s.reviewDate}>  ·  {when(r.createdAt)}</Text></Text>
              <Text style={s.reviewText}>{r.text}</Text>
            </View>
          ))
        )}
      </ScrollView>
    </SafeAreaView>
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
  tagRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 12 },
  tag: { borderWidth: 1, borderColor: Colors.olive, paddingHorizontal: 6, paddingVertical: 2, maxWidth: '100%' },
  tagText: { fontFamily: Font.label, fontSize: 12, color: Colors.olive, letterSpacing: 1 },
  collectBtn: { alignSelf: 'flex-start', borderWidth: 1, borderColor: Colors.rust, paddingHorizontal: 14, paddingVertical: 10, marginTop: 18 },
  collectBtnOn: { backgroundColor: Colors.rust },
  collectText: { fontFamily: Font.label, fontSize: 12, color: Colors.rust, letterSpacing: 1 },
  collectTextOn: { color: Colors.onRust },
  divider: { height: 1, backgroundColor: Colors.border, marginTop: 24 },
  sectionLabel: { fontFamily: Font.label, fontSize: 12, color: Colors.amberText, letterSpacing: 1, marginTop: 18 },
  empty: { fontFamily: Font.body, fontSize: 15, color: Colors.mutedText, marginTop: 12 },
  review: { backgroundColor: Colors.cardBg, borderLeftWidth: 2, borderLeftColor: Colors.rust, padding: 14, marginTop: 12 },
  reviewUser: { fontFamily: Font.label, fontSize: 12, color: Colors.cream },
  reviewDate: { color: Colors.mutedText },
  reviewText: { fontFamily: Font.body, fontSize: 16, color: Colors.cream, lineHeight: 24, opacity: 0.92, marginTop: 6 },
});
