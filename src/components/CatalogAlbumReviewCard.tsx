import React from 'react';
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { Colors } from '../theme/colors';
import { Font } from '../theme/typography';
import Avatar from './Avatar';
import { useProfile } from '../hooks/useProfile';
import type { CatalogAlbum, ProfileReview } from '../firebase/catalog';
import type { AlbumSeed } from '../screens/CatalogAlbumScreen';

function timeAgo(ts: number) {
  const d = Date.now() - ts;
  if (d < 3600000) return `${Math.max(1, Math.floor(d / 60000))}m ago`;
  if (d < 86400000) return `${Math.floor(d / 3600000)}h ago`;
  return `${Math.floor(d / 86400000)}d ago`;
}

// A review of a catalog album, shown in someone's list of reviews. Tapping it opens the album's
// page, where it can be edited (if it's yours) and other people's reviews sit alongside it.
export default function CatalogAlbumReviewCard({
  review, album, onOpenAlbum,
}: {
  review: ProfileReview;
  album?: CatalogAlbum;
  onOpenAlbum: (album: AlbumSeed) => void;
}) {
  const author = useProfile(review.uid);
  const handle = author?.username ?? review.username;
  const label = album ? `${album.artist} — ${album.title}` : 'Album review';
  return (
    <TouchableOpacity
      style={s.card}
      disabled={!album}
      onPress={() => album && onOpenAlbum({ id: album.id, title: album.title, artist: album.artist, cover: album.cover })}
      accessibilityRole="button"
      accessibilityLabel={`Review of ${label}`}
    >
      <Text style={s.label} numberOfLines={1}>{label}</Text>
      <View style={s.header}>
        <View style={s.avatar}>
          <Avatar uid={review.uid} name={handle} avatar={author?.avatar} size={32} />
        </View>
        <View>
          <Text style={s.username}>@{handle}</Text>
          <Text style={s.timestamp}>{timeAgo(review.createdAt)}{review.editedAt ? ' · edited' : ''}</Text>
        </View>
      </View>
      <Text style={s.text}>{review.text}</Text>
    </TouchableOpacity>
  );
}

const s = StyleSheet.create({
  card: { paddingHorizontal: 20, paddingTop: 16, paddingBottom: 14 },
  label: { fontFamily: Font.label, fontSize: 12, color: Colors.amberText, letterSpacing: 1, marginBottom: 8 },
  header: { flexDirection: 'row', alignItems: 'center', marginBottom: 8 },
  avatar: { marginRight: 10 },
  username: { fontFamily: Font.label, fontSize: 12, color: Colors.cream },
  timestamp: { fontFamily: Font.label, fontSize: 12, color: Colors.mutedText, marginTop: 1 },
  text: { fontFamily: Font.body, fontSize: 16, color: Colors.cream, lineHeight: 24, opacity: 0.92 },
});
