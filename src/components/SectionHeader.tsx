import React from 'react';
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { Colors } from '../theme/colors';
import { Font } from '../theme/typography';

// A profile section's small-caps title, with an optional action on the right ("+ ADD ALBUM").
export default function SectionHeader({
  label, action, onAction, style,
}: {
  label: string;
  action?: string;
  onAction?: () => void;
  style?: object;
}) {
  return (
    <View style={[s.row, style]}>
      <Text style={s.label}>{label}</Text>
      {action && onAction ? (
        <TouchableOpacity onPress={onAction} hitSlop={hit} accessibilityRole="button" accessibilityLabel={action}>
          <Text style={s.action}>{action}</Text>
        </TouchableOpacity>
      ) : null}
    </View>
  );
}

const hit = { top: 12, bottom: 12, left: 12, right: 12 };

const s = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 14 },
  label: { fontFamily: Font.label, fontSize: 12, color: Colors.amberText, letterSpacing: 1 },
  action: { fontFamily: Font.label, fontSize: 12, color: Colors.rust, letterSpacing: 1 },
});
