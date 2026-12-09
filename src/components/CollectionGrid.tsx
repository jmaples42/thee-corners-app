import React, { useState } from 'react';
import { View, Text, Image, TouchableOpacity, StyleSheet, useWindowDimensions } from 'react-native';
import { Colors } from '../theme/colors';
import { Font } from '../theme/typography';
import type { CollectionAlbum } from '../firebase/firestore';

const PAD = 20;
const GAP = 10;
const COLUMNS = 3;
const FIRST_SHOWN = 9;   // three rows; the rest is behind SEE ALL

// A wall of album covers with the title and artist under each. Newest first. Tapping a cover on
// your own profile offers to remove it.
export default function CollectionGrid({
  albums, onPressAlbum,
}: {
  albums: CollectionAlbum[];
  onPressAlbum?: (album: CollectionAlbum) => void;
}) {
  const { width } = useWindowDimensions();
  const [all, setAll] = useState(false);
  const size = Math.floor((width - PAD * 2 - GAP * (COLUMNS - 1)) / COLUMNS);
  const shown = all ? albums : albums.slice(0, FIRST_SHOWN);

  return (
    <View>
      <View style={s.grid}>
        {shown.map(a => (
          <TouchableOpacity
            key={a.id}
            style={{ width: size }}
            disabled={!onPressAlbum}
            onPress={() => onPressAlbum?.(a)}
            accessibilityRole={onPressAlbum ? 'button' : 'text'}
            accessibilityLabel={`${a.title} by ${a.artist}`}
          >
            {a.cover ? (
              <Image source={{ uri: a.cover }} style={{ width: size, height: size, backgroundColor: Colors.darkBrown }} />
            ) : (
              <View style={[s.noCover, { width: size, height: size }]}>
                <Text style={s.noCoverText} numberOfLines={3}>{a.title}</Text>
              </View>
            )}
            <Text style={s.title} numberOfLines={1}>{a.title}</Text>
            <Text style={s.artist} numberOfLines={1}>{a.artist}</Text>
          </TouchableOpacity>
        ))}
      </View>
      {albums.length > FIRST_SHOWN ? (
        <TouchableOpacity onPress={() => setAll(v => !v)} hitSlop={hit} style={s.moreBtn} accessibilityRole="button">
          <Text style={s.moreText}>{all ? 'SHOW LESS' : `SEE ALL ${albums.length}`}</Text>
        </TouchableOpacity>
      ) : null}
    </View>
  );
}

const hit = { top: 12, bottom: 12, left: 12, right: 12 };

const s = StyleSheet.create({
  grid: { flexDirection: 'row', flexWrap: 'wrap', columnGap: GAP, rowGap: 16 },
  title: { fontFamily: Font.label, fontSize: 12, lineHeight: 15, color: Colors.cream, marginTop: 6 },
  artist: { fontFamily: Font.body, fontSize: 12, lineHeight: 15, color: Colors.mutedText },
  noCover: { backgroundColor: Colors.darkBrown, padding: 8, justifyContent: 'center' },
  noCoverText: { fontFamily: Font.display, fontSize: 14, color: Colors.mutedText },
  moreBtn: { alignSelf: 'flex-start', marginTop: 18 },
  moreText: { fontFamily: Font.label, fontSize: 12, color: Colors.rust, letterSpacing: 1 },
});
