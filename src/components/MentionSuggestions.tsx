import React from 'react';
import { View, Text, ScrollView, TouchableOpacity, StyleSheet } from 'react-native';
import { Colors } from '../theme/colors';
import { Font } from '../theme/typography';
import Avatar from './Avatar';
import { useProfiles } from '../hooks/useProfile';
import { activeMention, suggestPeople, insertMention, Person } from '../utils/mentions';

// While you type "@" (or "@ot") in a corner's message box: the corner's other members who match, as
// a row to tap. Picking one fills in the full @handle and reports who was picked, so the message
// can store who it tags. Shows nothing when no @ is being typed, so it takes no room.
export default function MentionSuggestions({ text, memberUids, selfUid, onChangeText, onPick }: {
  text: string;
  memberUids: string[];
  selfUid: string;
  onChangeText: (text: string) => void;
  onPick: (person: Person) => void;
}) {
  const profiles = useProfiles(memberUids.filter(u => u !== selfUid));
  const active = activeMention(text);
  if (!active) return null;
  const byHandle = new Map(profiles.map(p => [p.username, p]));
  const options = suggestPeople(profiles.map(p => ({ uid: p.uid, handle: p.username })), active.query);
  if (!options.length) return null;
  return (
    <View style={ms.wrap}>
      <ScrollView horizontal keyboardShouldPersistTaps="always" showsHorizontalScrollIndicator={false} contentContainerStyle={ms.row}>
        {options.map(o => (
          <TouchableOpacity
            key={o.uid}
            style={ms.chip}
            onPress={() => { onChangeText(insertMention(text, active.start, o.handle)); onPick(o); }}
            accessibilityRole="button"
            accessibilityLabel={`Tag @${o.handle}`}
          >
            <Avatar uid={o.uid} name={o.handle} avatar={byHandle.get(o.handle)?.avatar} size={24} />
            <Text style={ms.handle} numberOfLines={1}>@{o.handle}</Text>
          </TouchableOpacity>
        ))}
      </ScrollView>
    </View>
  );
}

const ms = StyleSheet.create({
  wrap: { borderTopWidth: 1, borderTopColor: Colors.border, backgroundColor: Colors.cardBg },
  row: { paddingHorizontal: 16, paddingVertical: 8, gap: 8 },
  chip: {
    flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 10, paddingVertical: 6,
    borderWidth: 1, borderColor: Colors.border, backgroundColor: Colors.background,
  },
  handle: { fontFamily: Font.label, fontSize: 13, color: Colors.cream, maxWidth: 160 },
});
