import React from 'react';
import { View, Text, Modal, TouchableOpacity, TouchableWithoutFeedback, StyleSheet } from 'react-native';
import { Colors } from '../theme/colors';
import { Font } from '../theme/typography';
import Avatar from './Avatar';
import type { PublicProfile } from '../firebase/firestore';

// Shown once, right after someone's first drop lands: the moment they care most about being
// seen. It points at the profile, and that's all.
export default function FinishProfileSheet({
  visible, profile, onFinish, onDismiss,
}: {
  visible: boolean;
  profile: PublicProfile;
  onFinish: () => void;
  onDismiss: () => void;
}) {
  const needs = [
    !profile.avatar?.emoji && 'an avatar',
    !profile.bio?.trim() && 'a short bio',
  ].filter(Boolean) as string[];

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onDismiss}>
      <TouchableWithoutFeedback onPress={onDismiss}>
        <View style={s.backdrop}>
          <TouchableWithoutFeedback>
            <View style={s.sheet} accessibilityViewIsModal>
              <View style={s.grabber} />
              <View style={s.avatarWrap}>
                <Avatar uid={profile.uid} name={profile.username} avatar={profile.avatar} size={64} />
              </View>
              <Text style={s.title} maxFontSizeMultiplier={1.3}>Your first drop is in.</Text>
              <Text style={s.body} maxFontSizeMultiplier={1.3}>
                Your corner can see it now. Tap @{profile.username} and they'll land on your profile
                {needs.length ? `, so add ${needs.join(' and ')} to make it yours.` : '.'}
              </Text>
              <TouchableOpacity style={s.primary} onPress={onFinish} activeOpacity={0.85} accessibilityRole="button">
                <Text style={s.primaryText} maxFontSizeMultiplier={1.3}>FINISH YOUR PROFILE</Text>
              </TouchableOpacity>
              <TouchableOpacity style={s.secondary} onPress={onDismiss} activeOpacity={0.7} accessibilityRole="button">
                <Text style={s.secondaryText} maxFontSizeMultiplier={1.3}>Not now</Text>
              </TouchableOpacity>
            </View>
          </TouchableWithoutFeedback>
        </View>
      </TouchableWithoutFeedback>
    </Modal>
  );
}

const s = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(26,18,14,0.45)', justifyContent: 'flex-end' },
  sheet: {
    backgroundColor: Colors.background,
    borderTopLeftRadius: 24, borderTopRightRadius: 24,
    paddingHorizontal: 24, paddingTop: 12, paddingBottom: 40,
    borderTopWidth: 1, borderColor: Colors.border,
    alignItems: 'center',
  },
  grabber: { width: 40, height: 4, borderRadius: 2, backgroundColor: Colors.border, marginBottom: 20 },
  avatarWrap: { borderRadius: 14, overflow: 'hidden', marginBottom: 16 },
  title: { fontFamily: Font.display, fontSize: 24, color: Colors.cream, textAlign: 'center', letterSpacing: -0.3 },
  body: {
    fontFamily: Font.body, fontSize: 15, lineHeight: 22, color: Colors.mutedText,
    textAlign: 'center', marginTop: 8, marginBottom: 24,
  },
  primary: {
    alignSelf: 'stretch', backgroundColor: Colors.rust, borderRadius: 14,
    paddingVertical: 16, alignItems: 'center',
  },
  primaryText: { fontFamily: Font.label, fontSize: 14, letterSpacing: 1, color: Colors.onRust },
  secondary: { paddingVertical: 14, paddingHorizontal: 24, marginTop: 4 },
  secondaryText: { fontFamily: Font.label, fontSize: 14, color: Colors.mutedText },
});
