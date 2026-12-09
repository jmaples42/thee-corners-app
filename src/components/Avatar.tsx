import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { Font } from '../theme/typography';
import { avatarColorFor, avatarSymbol } from '../theme/avatar';
import type { Avatar as AvatarData } from '../firebase/firestore';

// No tile: two big letters set like an element symbol ("Lt"), in the person's color, straight on
// the page. Or the emoji they picked, just as big. Everyone has one by default (the color is
// derived from their uid); a photo will take over the same square slot later.
// Rough advance widths (in em) for Inter Tight ExtraBold, enough to keep "Mw" inside the slot while
// "Lt" stays big. Sizing it here, not with adjustsFontSizeToFit, keeps it identical everywhere.
function emWidth(c: string): number {
  if ('ijl'.includes(c.toLowerCase()) && c === c.toLowerCase()) return 0.34;
  if ('trf'.includes(c)) return 0.42;
  if (c === 'I') return 0.36;
  if ('mM'.includes(c)) return 0.98;
  if ('wW'.includes(c)) return c === 'W' ? 1.08 : 0.95;
  if (c >= 'A' && c <= 'Z') return 0.74;
  return 0.64;
}

export default function Avatar({
  uid, name, avatar, size = 34,
}: {
  uid: string;
  name: string;
  avatar?: AvatarData;
  size?: number;
}) {
  const color = avatarColorFor(uid, avatar?.color).bg;
  const emoji = !!avatar?.emoji;
  const symbol = avatarSymbol(name);
  const ems = symbol.split('').reduce((w, c) => w + emWidth(c), 0) - 0.06 * symbol.length;
  const fontSize = emoji ? size * 0.78 : Math.min(size * 0.82, (size * 1.02) / ems);
  return (
    <View style={[s.slot, { width: size, height: size }]} accessibilityLabel={`${name}'s avatar`}>
      <Text
        style={[
          emoji ? s.emoji : s.symbol,
          { fontSize, lineHeight: size, color, width: size, ...(emoji ? null : { letterSpacing: -fontSize * 0.06 }) },
        ]}
        numberOfLines={1}
        maxFontSizeMultiplier={1}
      >
        {emoji ? avatar!.emoji : symbol}
      </Text>
    </View>
  );
}

const s = StyleSheet.create({
  slot: { alignItems: 'center', justifyContent: 'center' },
  symbol: { fontFamily: Font.display, textAlign: 'center' },
  emoji: { textAlign: 'center' },
});
