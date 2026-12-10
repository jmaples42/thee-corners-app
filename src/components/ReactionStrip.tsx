import React from 'react';
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { Colors } from '../theme/colors';
import { Font } from '../theme/typography';

export const REACTIONS = ['🔥', '🫀', '🌙', '🐘'];

// The four reactions used everywhere in Corners, with how many people chose each. Yours is filled.
export default function ReactionStrip({
  reactions, currentUid, onToggle,
}: {
  reactions: Record<string, string[]>;
  currentUid: string;
  onToggle: (emoji: string, hasReacted: boolean) => void;
}) {
  return (
    <View style={rs.strip}>
      {REACTIONS.map(emoji => {
        const uids = reactions[emoji] ?? [];
        const active = uids.includes(currentUid);
        return (
          <TouchableOpacity
            key={emoji}
            style={[rs.btn, active && rs.btnActive]}
            onPress={() => onToggle(emoji, active)}
            accessibilityRole="button"
            accessibilityLabel={`${emoji} ${uids.length}${active ? ', yours' : ''}`}
          >
            <Text style={rs.emoji}>{emoji}</Text>
            {uids.length > 0 && <Text style={rs.count}>{uids.length}</Text>}
          </TouchableOpacity>
        );
      })}
    </View>
  );
}

const rs = StyleSheet.create({
  strip: { flexDirection: 'row', gap: 6, marginTop: 10 },
  btn: {
    flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 8, paddingVertical: 6,
    borderWidth: 1, borderColor: Colors.border, backgroundColor: Colors.cardBg,
  },
  btnActive: { borderColor: Colors.rust, backgroundColor: '#2a1510' },
  emoji: { fontSize: 13 },
  count: { fontFamily: Font.label, fontSize: 12, color: Colors.mutedText },
});
