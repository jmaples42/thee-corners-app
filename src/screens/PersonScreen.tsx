import React from 'react';
import { View, Text, TouchableOpacity, StyleSheet, SafeAreaView, ScrollView, ActivityIndicator } from 'react-native';
import { Colors } from '../theme/colors';
import { Font } from '../theme/typography';
import { useProfile } from '../hooks/useProfile';
import { genreLabel } from '../config/genres';
import Avatar from '../components/Avatar';
import PostCard from '../components/PostCard';
import CommentCard from '../components/CommentCard';
import { useMe } from '../hooks/useMe';
import { useReviewsBy } from '../hooks/useReviewsBy';
import { usePersonDrops } from '../hooks/usePersonDrops';

const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];

// Someone else's profile. The profile record (avatar, handle, bio, sounds) and their reviews are
// visible to every signed-in person; their drops only show for corners you are both in.
export default function PersonScreen({
  uid, fallbackName, onBack,
}: {
  uid: string;
  fallbackName?: string;
  onBack: () => void;
}) {
  const profile = useProfile(uid);
  const handle = profile?.username ?? fallbackName ?? '';
  const joined = profile?.createdAt ? new Date(profile.createdAt) : null;
  const me = useMe();
  const { shared, drops } = usePersonDrops(uid);
  const { reviews, releases } = useReviewsBy(uid);
  const cornerName = (id: string) => shared?.find(c => c.id === id)?.name ?? '';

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

          {shared !== undefined ? (
            <View style={s.section}>
              <Text style={s.sectionLabel}>DROPS IN YOUR CORNERS</Text>
              {shared.length === 0 ? (
                <Text style={s.empty}>You're not in a corner with @{handle} yet. What people drop is only seen by the corners they drop it in.</Text>
              ) : drops === undefined ? null : drops.length === 0 ? (
                <Text style={s.empty}>Nothing from @{handle} in {shared.length === 1 ? shared[0].name : 'your shared corners'} yet.</Text>
              ) : (
                <View style={s.bleed}>
                  {drops.map(post => (
                    <PostCard key={post.id} post={post} currentUid={me?.uid ?? ''} cornerId={post.cornerId} inCorner={cornerName(post.cornerId)} />
                  ))}
                </View>
              )}
            </View>
          ) : null}

          {reviews.length > 0 ? (
            <View style={s.section}>
              <Text style={s.sectionLabel}>REVIEWS</Text>
              <View style={s.bleed}>
                {reviews.map(comment => {
                  const release = releases[comment.releaseId];
                  return (
                    <CommentCard
                      key={comment.id}
                      comment={comment}
                      currentUid={me?.uid ?? ''}
                      releaseId={comment.releaseId}
                      releaseLabel={release ? `${release.artist} — ${release.title}` : undefined}
                    />
                  );
                })}
              </View>
            </View>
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
  sectionLabel: { fontFamily: Font.label, fontSize: 12, color: Colors.amberText, letterSpacing: 1, marginBottom: 16 },
  empty: { fontFamily: Font.body, fontSize: 15, color: Colors.mutedText, lineHeight: 22 },
  bleed: { marginHorizontal: -20 },
  note: { fontFamily: Font.body, fontSize: 15, color: Colors.mutedText, marginTop: 16, textAlign: 'center' },
});
