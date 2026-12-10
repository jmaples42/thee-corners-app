import React, { useState } from 'react';
import { View, Text, TouchableOpacity, StyleSheet, SafeAreaView, ScrollView, ActivityIndicator, Alert } from 'react-native';
import { Colors } from '../theme/colors';
import { Font } from '../theme/typography';
import { useProfile } from '../hooks/useProfile';
import { genreLabel } from '../config/genres';
import Avatar from '../components/Avatar';
import PostCard from '../components/PostCard';
import CommentCard from '../components/CommentCard';
import CatalogAlbumReviewCard from '../components/CatalogAlbumReviewCard';
import { reviewTimeline } from '../utils/reviewTimeline';
import { useReported } from '../hooks/useReported';
import { useBlocked } from '../hooks/useBlocked';
import { blockPerson, unblockPerson } from '../firebase/blocks';
import { db } from '../firebase/config';
import { reportContent, reportKey } from '../firebase/reports';
import { promptReport } from '../utils/reportPrompt';
import { useMe } from '../hooks/useMe';
import { useReviewsBy } from '../hooks/useReviewsBy';
import { usePersonDrops } from '../hooks/usePersonDrops';
import { useCollection } from '../hooks/useCollection';
import SectionHeader from '../components/SectionHeader';
import FavoriteArtists from '../components/FavoriteArtists';
import CollectionGrid from '../components/CollectionGrid';
import type { AlbumSeed } from './CatalogAlbumScreen';

const RECENT_DROPS = 5;
const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];

// Someone else's profile. The profile record (avatar, handle, bio, sounds) and their reviews are
// visible to every signed-in person; their drops only show for corners you are both in.
export default function PersonScreen({
  uid, fallbackName, onBack, onOpenAlbum,
}: {
  uid: string;
  fallbackName?: string;
  onBack: () => void;
  onOpenAlbum: (album: AlbumSeed) => void;
}) {
  const profile = useProfile(uid);
  const handle = profile?.username ?? fallbackName ?? '';
  const joined = profile?.createdAt ? new Date(profile.createdAt) : null;
  const me = useMe();
  const { shared, drops } = usePersonDrops(uid);
  const { reviews, releases, catalogReviews, albums } = useReviewsBy(uid);
  const reported = useReported(me?.uid ?? '');
  const timeline = reviewTimeline(reviews, catalogReviews, reported);
  const cornerName = (id: string) => shared?.find(c => c.id === id)?.name ?? '';
  const collection = useCollection(uid);
  const favorites = profile?.favoriteArtists ?? [];
  const [allDrops, setAllDrops] = useState(false);
  const isBlocked = useBlocked(me?.uid ?? '').has(uid);
  const confirmBlock = () => Alert.alert(
    `Block @${handle}?`,
    "You won't see their drops, messages or reviews, and they won't be told. You can unblock them from your profile any time.",
    [
      { text: 'Block', style: 'destructive', onPress: () => { blockPerson(db, me?.uid ?? '', uid).catch(() => Alert.alert("Couldn't block", 'Check your connection and try again.')); } },
      { text: 'Cancel', style: 'cancel' },
    ],
  );
  const unblock = () => { unblockPerson(db, me?.uid ?? '', uid).catch(() => Alert.alert("Couldn't unblock", 'Check your connection and try again.')); };
  const reportedPerson = reported.has(reportKey('user', uid, uid));
  const reportPerson = () => promptReport(async reason => {
    await reportContent(db, me?.uid ?? '', {
      kind: 'user', parentId: uid, targetId: uid, authorUid: uid,
      text: `@${handle}${profile?.bio ? ` — ${profile.bio}` : ''}`, reason,
    });
  }, { subject: 'person', hides: false });

  return (
    <SafeAreaView style={s.container}>
      <View style={s.topBar}>
        <TouchableOpacity onPress={onBack} hitSlop={hit} accessibilityLabel="Back">
          <Text style={s.backText}>←</Text>
        </TouchableOpacity>
        <View style={{ width: 22 }} />
      </View>

      {profile === undefined ? (
        <View style={s.center}><ActivityIndicator color={Colors.amber} /></View>
      ) : (
        <ScrollView contentContainerStyle={s.inner} showsVerticalScrollIndicator={false}>
          <View style={s.hero}>
            <Avatar uid={uid} name={handle} avatar={profile?.avatar} size={96} />
            <Text style={s.name}>@{handle}</Text>
            {profile?.bio ? <Text style={s.bio}>{profile.bio}</Text> : null}
            {profile?.genres?.length ? (
              <View style={s.pillRow}>
                {profile.genres.map(g => (
                  <View key={g} style={s.pill}><Text style={s.pillText}>{genreLabel(g).toUpperCase()}</Text></View>
                ))}
              </View>
            ) : null}
            {joined ? <Text style={s.since}>ON CORNERS SINCE {MONTHS[joined.getMonth()]} {joined.getFullYear()}</Text> : null}
            {profile === null ? (
              <Text style={s.note}>They haven't set up their profile yet.</Text>
            ) : null}
          </View>

          {isBlocked ? (
            <View style={s.section}>
              <Text style={s.empty}>You blocked @{handle}. Their drops, messages and reviews are hidden from you, and they haven't been told.</Text>
              <TouchableOpacity style={s.blockBtn} onPress={unblock} accessibilityRole="button" accessibilityLabel={`Unblock @${handle}`}>
                <Text style={s.blockText}>UNBLOCK @{handle.toUpperCase()}</Text>
              </TouchableOpacity>
            </View>
          ) : null}

          {!isBlocked && favorites.length > 0 ? (
            <View style={s.section}>
              <SectionHeader label="FAVORITE ARTISTS" />
              <FavoriteArtists artists={favorites} />
            </View>
          ) : null}

          {!isBlocked && shared !== undefined ? (
            <View style={s.section}>
              <Text style={s.sectionLabel}>RECENT DROPS IN YOUR CORNERS</Text>
              {shared.length === 0 ? (
                <Text style={s.empty}>You're not in a corner with @{handle} yet. What people drop is only seen by the corners they drop it in.</Text>
              ) : drops === undefined ? null : drops.length === 0 ? (
                <Text style={s.empty}>Nothing from @{handle} in {shared.length === 1 ? shared[0].name : 'your shared corners'} yet.</Text>
              ) : (
                <View style={s.bleed}>
                  {(allDrops ? drops : drops.slice(0, RECENT_DROPS)).map(post => (
                    <PostCard key={post.id} post={post} currentUid={me?.uid ?? ''} cornerId={post.cornerId} inCorner={cornerName(post.cornerId)} />
                  ))}
                  {drops.length > RECENT_DROPS ? (
                    <TouchableOpacity onPress={() => setAllDrops(v => !v)} hitSlop={hit} style={s.moreBtn} accessibilityRole="button">
                      <Text style={s.moreText}>{allDrops ? 'SHOW LESS' : `SEE ALL ${drops.length}`}</Text>
                    </TouchableOpacity>
                  ) : null}
                </View>
              )}
            </View>
          ) : null}

          {!isBlocked && collection && collection.length > 0 ? (
            <View style={s.section}>
              <SectionHeader label="COLLECTION" />
              <CollectionGrid albums={collection} onPressAlbum={onOpenAlbum} />
            </View>
          ) : null}

          {!isBlocked && timeline.length > 0 ? (
            <View style={s.section}>
              <Text style={s.sectionLabel}>REVIEWS</Text>
              <View style={s.bleed}>
                {timeline.map(item => item.kind === 'album' ? (
                  <CatalogAlbumReviewCard key={item.key} review={item.review} album={albums[item.review.albumId]} onOpenAlbum={onOpenAlbum} />
                ) : (
                  <CommentCard
                    key={item.key}
                    comment={item.comment}
                    currentUid={me?.uid ?? ''}
                    releaseId={item.comment.releaseId}
                    releaseLabel={releases[item.comment.releaseId] ? `${releases[item.comment.releaseId].artist} — ${releases[item.comment.releaseId].title}` : undefined}
                  />
                ))}
              </View>
            </View>
          ) : null}

          {profile && !isBlocked ? (
            <TouchableOpacity style={s.reportBtn} onPress={confirmBlock} accessibilityRole="button" accessibilityLabel={`Block @${handle}`}>
              <Text style={s.reportText}>BLOCK @{handle.toUpperCase()}</Text>
            </TouchableOpacity>
          ) : null}

          {profile ? (
            <TouchableOpacity
              style={[s.reportBtn, { marginTop: 0 }]}
              onPress={reportPerson}
              disabled={reportedPerson}
              accessibilityRole="button"
              accessibilityLabel={reportedPerson ? `You reported @${handle}` : `Report @${handle}`}
            >
              <Text style={s.reportText}>{reportedPerson ? `YOU REPORTED @${handle.toUpperCase()}` : `REPORT @${handle.toUpperCase()}`}</Text>
            </TouchableOpacity>
          ) : null}
        </ScrollView>
      )}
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
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  inner: { paddingHorizontal: 20, paddingTop: 32, paddingBottom: 48 },
  hero: { alignItems: 'center' },
  name: { fontFamily: Font.display, fontSize: 28, color: Colors.cream, marginTop: 16, textAlign: 'center' },
  bio: { fontFamily: Font.body, fontSize: 16, lineHeight: 23, color: Colors.cream, marginTop: 14, textAlign: 'center' },
  pillRow: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 6, marginTop: 16 },
  pill: { borderWidth: 1, borderColor: Colors.olive, paddingHorizontal: 8, paddingVertical: 3 },
  pillText: { fontFamily: Font.label, fontSize: 12, color: Colors.olive, letterSpacing: 1 },
  since: { fontFamily: Font.label, fontSize: 12, color: Colors.mutedText, letterSpacing: 1, marginTop: 24 },
  section: { marginTop: 40 },
  blockBtn: { alignSelf: 'center', marginTop: 20, borderWidth: 1, borderColor: Colors.border, paddingVertical: 14, paddingHorizontal: 22 },
  blockText: { fontFamily: Font.label, fontSize: 13, color: Colors.rust, letterSpacing: 1 },
  reportBtn: { alignSelf: 'center', marginTop: 36, paddingVertical: 12, paddingHorizontal: 8 },
  reportText: { fontFamily: Font.label, fontSize: 12, color: Colors.mutedText, letterSpacing: 1 },
  sectionLabel: { fontFamily: Font.label, fontSize: 12, color: Colors.amberText, letterSpacing: 1, marginBottom: 16 },
  empty: { fontFamily: Font.body, fontSize: 15, color: Colors.mutedText, lineHeight: 22 },
  bleed: { marginHorizontal: -20 },
  moreBtn: { alignSelf: 'flex-start', marginTop: 14, marginLeft: 20 },
  moreText: { fontFamily: Font.label, fontSize: 12, color: Colors.rust, letterSpacing: 1 },
  note: { fontFamily: Font.body, fontSize: 15, color: Colors.mutedText, marginTop: 16, textAlign: 'center' },
});
