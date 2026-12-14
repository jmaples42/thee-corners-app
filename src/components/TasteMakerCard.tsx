import React, { forwardRef, useState } from 'react';
import { View, Text, Image, StyleSheet } from 'react-native';
import { Colors } from '../theme/colors';
import { Font } from '../theme/typography';
import type { Persona } from '../utils/persona';

interface Props {
  persona: Persona;
  // Shown as "with a streak of ..." when a second persona nearly fit.
  also?: Persona;
  genres: string[];
  era?: string;
  // 0 = crowd-pleaser, 1 = deep diver
  position: number | null;
  topAlbum?: { title: string; artist: string; cover?: string };
}

// The shareable card: what kind of taste maker someone is. It is what gets turned into a picture when
// they share, so it holds only what they'd want to post (no name, no email), at least 4:5.
const TasteMakerCard = forwardRef<View, Props>(function TasteMakerCard({ persona, also, genres, era, position, topAlbum }, ref) {
  // At least 4:5, but it grows when a long description needs the room, so nothing is cut off in the shared picture.
  const [width, setWidth] = useState(0);
  return (
    <View
      ref={ref}
      collapsable={false}
      onLayout={e => setWidth(e.nativeEvent.layout.width)}
      style={[s.card, width ? { minHeight: width * 1.25 } : null]}
    >
      <View style={s.top}>
        {/* the Corners lockup (mark + wordmark), dark on the card's light background; 3.83:1 */}
        <Image source={require('../../assets/logo-lockup.png')} style={s.lockup} accessibilityLabel="Corners" />
        <Text style={s.brand}>TASTE. MAKER.</Text>
      </View>
      <View style={s.middle}>
        <Text style={s.name}>{persona.name}</Text>
        <Text style={s.pitch}>{persona.pitch}</Text>
        {also ? <Text style={s.also}>with a streak of {also.name}</Text> : null}
      </View>
      <View style={s.stats}>
        {genres.length > 0 ? (
          <View style={s.stat}>
            <Text style={s.statLabel}>TOP GENRES</Text>
            <Text style={s.statValue} numberOfLines={3}>{genres.join('\n')}</Text>
          </View>
        ) : null}
        {era ? (
          <View style={s.stat}>
            <Text style={s.statLabel}>ERA</Text>
            <Text style={s.statValue}>{era}</Text>
          </View>
        ) : null}
        {topAlbum ? (
          <View style={[s.stat, s.albumStat]}>
            <Text style={s.statLabel}>TOP ALBUM</Text>
            <View style={s.albumRow}>
              {topAlbum.cover ? <Image source={{ uri: topAlbum.cover }} style={s.cover} /> : <View style={[s.cover, { backgroundColor: Colors.border }]} />}
              <View style={{ flex: 1 }}>
                <Text style={s.albumTitle} numberOfLines={2}>{topAlbum.title}</Text>
                <Text style={s.albumArtist} numberOfLines={1}>{topAlbum.artist}</Text>
              </View>
            </View>
          </View>
        ) : null}
      </View>
      {position !== null ? (
        <View>
          <View style={s.track}><View style={[s.dot, { left: `${Math.round(position * 100)}%` }]} /></View>
          <View style={s.ends}>
            <Text style={s.end}>CROWD-PLEASER</Text>
            <Text style={s.end}>DEEP DIVER</Text>
          </View>
        </View>
      ) : null}
      <Text style={s.link}>corners.thefanlab.com/taste</Text>
    </View>
  );
});

export default TasteMakerCard;

const s = StyleSheet.create({
  card: {
    backgroundColor: Colors.darkBrown, borderWidth: 1, borderColor: Colors.rust,
    padding: 22, justifyContent: 'space-between',
  },
  top: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  lockup: { width: 92, height: 24 },
  brand: { fontFamily: Font.label, fontSize: 13, color: Colors.amberText, letterSpacing: 3 },
  middle: { gap: 12 },
  name: { fontFamily: Font.display, fontSize: 36, lineHeight: 40, color: Colors.cream },
  pitch: { fontFamily: Font.body, fontSize: 16, lineHeight: 23, color: Colors.cream },
  also: { fontFamily: Font.label, fontSize: 12, color: Colors.amberText, letterSpacing: 0.5 },
  stats: { flexDirection: 'row', flexWrap: 'wrap', gap: 18 },
  stat: { minWidth: 100 },
  albumStat: { flexBasis: '100%' },
  statLabel: { fontFamily: Font.label, fontSize: 10, color: Colors.mutedText, letterSpacing: 1.5, marginBottom: 4 },
  statValue: { fontFamily: Font.body, fontSize: 14, lineHeight: 19, color: Colors.cream },
  albumRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  cover: { width: 44, height: 44 },
  albumTitle: { fontFamily: Font.label, fontSize: 13, color: Colors.cream },
  albumArtist: { fontFamily: Font.body, fontSize: 12, color: Colors.mutedText, marginTop: 1 },
  track: { height: 4, backgroundColor: Colors.border, marginHorizontal: 7, justifyContent: 'center' },
  dot: { position: 'absolute', width: 14, height: 14, borderRadius: 7, backgroundColor: Colors.rust, marginLeft: -7, top: -5 },
  ends: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 10 },
  link: { fontFamily: Font.label, fontSize: 11, color: Colors.amberText, letterSpacing: 1, textAlign: 'center' },
  end: { fontFamily: Font.label, fontSize: 9, color: Colors.mutedText, letterSpacing: 1 },
});
