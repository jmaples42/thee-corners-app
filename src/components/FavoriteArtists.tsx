import React from 'react';
import { View, Text, Image, TouchableOpacity, StyleSheet, useWindowDimensions } from 'react-native';
import { Colors } from '../theme/colors';
import { Font } from '../theme/typography';
import { avatarSymbol } from '../theme/avatar';
import type { FavoriteArtist } from '../firebase/firestore';
import { FAVORITES_MAX } from '../firebase/profiles';

const PAD = 20;   // the screen's side padding
const GAP = 10;

// The four artists pinned at the top of a profile, in a row of equal squares (the Letterboxd
// "favorite films" idea). When it's your own profile the empty slots show a + to fill them;
// on someone else's only the filled ones show.
export default function FavoriteArtists({
  artists, editable, onSlotPress,
}: {
  artists: FavoriteArtist[];
  editable?: boolean;
  onSlotPress?: (index: number) => void;
}) {
  const { width } = useWindowDimensions();
  const size = Math.floor((width - PAD * 2 - GAP * (FAVORITES_MAX - 1)) / FAVORITES_MAX);
  const slots = Array.from({ length: FAVORITES_MAX }, (_, i) => artists[i]);
  const shown = editable ? slots : slots.filter(Boolean);

  return (
    <View style={s.row}>
      {shown.map((a, i) => {
        // On someone else's profile `shown` has no gaps, so the index is the slot.
        return a ? (
          <TouchableOpacity
            key={a.id}
            style={{ width: size }}
            disabled={!editable}
            onPress={() => onSlotPress?.(i)}
            accessibilityRole={editable ? 'button' : 'text'}
            accessibilityLabel={editable ? `Favorite artist ${i + 1}: ${a.name}. Change` : a.name}
          >
            {a.image ? (
              <Image source={{ uri: a.image }} style={{ width: size, height: size, backgroundColor: Colors.darkBrown }} />
            ) : (
              <View style={[s.noImage, { width: size, height: size }]}>
                <Text style={[s.noImageText, { fontSize: size * 0.4 }]} maxFontSizeMultiplier={1}>{avatarSymbol(a.name)}</Text>
              </View>
            )}
            <Text style={s.name} numberOfLines={2}>{a.name}</Text>
          </TouchableOpacity>
        ) : (
          <TouchableOpacity
            key={`empty-${i}`}
            style={[s.empty, { width: size, height: size }]}
            onPress={() => onSlotPress?.(i)}
            accessibilityRole="button"
            accessibilityLabel={`Add favorite artist ${i + 1}`}
          >
            <Text style={s.plus}>+</Text>
          </TouchableOpacity>
        );
      })}
    </View>
  );
}

const s = StyleSheet.create({
  row: { flexDirection: 'row', gap: GAP, alignItems: 'flex-start' },
  name: { fontFamily: Font.label, fontSize: 12, lineHeight: 15, color: Colors.cream, marginTop: 6 },
  noImage: { backgroundColor: Colors.darkBrown, alignItems: 'center', justifyContent: 'center' },
  noImageText: { fontFamily: Font.display, color: Colors.mutedText },
  empty: { borderWidth: 1, borderStyle: 'dashed', borderColor: Colors.border, alignItems: 'center', justifyContent: 'center' },
  plus: { fontFamily: Font.display, fontSize: 28, color: Colors.mutedText },
});
