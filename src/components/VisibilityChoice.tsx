import React from 'react';
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { Colors } from '../theme/colors';
import { Font } from '../theme/typography';
import { PRIVATE_CORNER_LIMIT } from '../config/corners';

// Private or public, as two tappable cards. Used when making a corner and when the owner changes it.
export default function VisibilityChoice({
  isPublic, onChange, disabled,
}: { isPublic: boolean; onChange: (isPublic: boolean) => void; disabled?: boolean }) {
  const option = (value: boolean, title: string, body: string) => {
    const on = isPublic === value;
    return (
      <TouchableOpacity
        style={[s.card, on && s.cardOn, disabled && { opacity: 0.5 }]}
        onPress={() => !on && onChange(value)}
        disabled={disabled}
        activeOpacity={0.8}
        accessibilityRole="radio"
        accessibilityState={{ selected: on }}
      >
        <View style={s.row}>
          <View style={[s.dot, on && s.dotOn]} />
          <Text style={s.title}>{title}</Text>
        </View>
        <Text style={s.body}>{body}</Text>
      </TouchableOpacity>
    );
  };
  return (
    <View style={{ gap: 8 }}>
      {option(false, 'PRIVATE', `Only people you invite can see it. Up to ${PRIVATE_CORNER_LIMIT} people, you included.`)}
      {option(true, 'PUBLIC', 'Anyone in Corners can read it and ask to join. You approve who gets in. No limit on people.')}
    </View>
  );
}

const s = StyleSheet.create({
  card: { borderWidth: 1, borderColor: Colors.border, backgroundColor: Colors.cardBg, padding: 14 },
  cardOn: { borderColor: Colors.rust },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 6 },
  dot: { width: 14, height: 14, borderRadius: 7, borderWidth: 1, borderColor: Colors.mutedText },
  dotOn: { borderColor: Colors.rust, backgroundColor: Colors.rust },
  title: { fontFamily: Font.label, fontSize: 12, color: Colors.cream, letterSpacing: 1 },
  body: { fontFamily: Font.body, fontSize: 14, color: Colors.mutedText, lineHeight: 21 },
});
