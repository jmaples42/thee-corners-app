import React from 'react';
import { View, StyleSheet } from 'react-native';
import { Colors } from '../theme/colors';

// Where you are in the first-run intro: one dot per screen, the current one long and rose.
export default function StepDots({ index, total }: { index: number; total: number }) {
  return (
    <View style={s.row} accessibilityRole="text" accessibilityLabel={`Step ${index + 1} of ${total}`}>
      {Array.from({ length: total }, (_, i) => (
        <View key={i} style={[s.dot, i === index && s.on, i < index && s.done]} />
      ))}
    </View>
  );
}

const s = StyleSheet.create({
  row: { flexDirection: 'row', gap: 6 },
  dot: { width: 8, height: 8, backgroundColor: Colors.border },
  on: { width: 22, backgroundColor: Colors.rust },
  done: { backgroundColor: Colors.mutedText },
});
