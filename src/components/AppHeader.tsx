import React from 'react';
import { View, Image, TouchableOpacity, StyleSheet, LayoutChangeEvent } from 'react-native';
import { BlurView } from 'expo-blur';
import { Colors } from '../theme/colors';
import Avatar from './Avatar';
import { avatarColorFor } from '../theme/avatar';
import { useMe } from '../hooks/useMe';
import { useProfile } from '../hooks/useProfile';

// Pinned top bar: the Corners lockup on the left, actions on the right. It floats over the
// list (absolute) so content scrolls under a frosted layer, like hearhear's home screen.
// The screen must pad its list by the height reported through onHeight.
export const HEADER_LOCKUP = { width: 107, height: 28 }; // logo-lockup.png is 3.83:1

// Your own avatar, top right on every main screen; it opens your profile.
function MeButton() {
  const me = useMe();
  const profile = useProfile(me?.uid ?? '');
  if (!me) return null;
  return (
    <TouchableOpacity onPress={me.openProfile} accessibilityRole="button" accessibilityLabel="Your profile" hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}>
      <View style={[s.ring, { borderColor: avatarColorFor(me.uid, profile?.avatar?.color).bg }]}>
        <Avatar uid={me.uid} name={profile?.username || ''} avatar={profile?.avatar} size={26} />
      </View>
    </TouchableOpacity>
  );
}

export default function AppHeader({
  right, onHeight,
}: {
  right?: React.ReactNode;
  onHeight?: (h: number) => void;
}) {
  const onLayout = (e: LayoutChangeEvent) => onHeight?.(e.nativeEvent.layout.height);
  return (
    <View style={s.wrap} onLayout={onLayout} pointerEvents="box-none">
      <BlurView intensity={40} tint="light" style={StyleSheet.absoluteFill} />
      <View style={s.tint} pointerEvents="none" />
      <View style={s.row}>
        <Image
          source={require('../../assets/logo-lockup.png')}
          style={HEADER_LOCKUP}
          accessibilityRole="image"
          accessibilityLabel="Corners"
        />
        <View style={s.actions}>{right}<MeButton /></View>
      </View>
      <View style={s.rule} pointerEvents="none" />
    </View>
  );
}

const s = StyleSheet.create({
  wrap: { position: 'absolute', top: 0, left: 0, right: 0, zIndex: 10 },
  tint: { ...StyleSheet.absoluteFillObject, backgroundColor: 'rgba(241,233,207,0.72)' },
  row: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingHorizontal: 20, paddingTop: 8, paddingBottom: 12,
  },
  // The letters have no tile, so up here, where nothing sits beside them, a thin square (an element
  // box, like the symbol it holds) says "this is you".
  ring: { width: 38, height: 38, borderWidth: 1.5, alignItems: 'center', justifyContent: 'center' },
  actions: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  rule: { height: 1, backgroundColor: Colors.border },
});
