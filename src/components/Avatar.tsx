import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { Font } from '../theme/typography';
import { avatarColorFor } from '../theme/avatar';
import type { Avatar as AvatarData } from '../firebase/firestore';

// A square tile: the person's chosen emoji, or their initial on a color. Everyone has one by
// default (the color is derived from their uid); a photo will take over the same slot later.
export default function Avatar({
  uid, name, avatar, size = 34,
}: {
  uid: string;
  name: string;
  avatar?: AvatarData;
  size?: number;
}) {
  const c = avatarColorFor(uid, avatar?.color);
  const glyph = avatar?.emoji || (name.replace(/^@/, '')[0] ?? '?').toUpperCase();
  return (
    <View style={[s.tile, { width: size, height: size, backgroundColor: c.bg }]} accessibilityLabel={`${name}'s avatar`}>
      <Text
        style={[avatar?.emoji ? s.emoji : s.initial, { color: c.fg, fontSize: size * (avatar?.emoji ? 0.52 : 0.46) }]}
        maxFontSizeMultiplier={1}
      >
        {glyph}
      </Text>
    </View>
  );
}

const s = StyleSheet.create({
  tile: { alignItems: 'center', justifyContent: 'center' },
  initial: { fontFamily: Font.display },
  emoji: {},
});
