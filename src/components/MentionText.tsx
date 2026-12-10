import React from 'react';
import { Text, StyleProp, TextStyle } from 'react-native';
import { Colors } from '../theme/colors';
import { Font } from '../theme/typography';
import { useProfiles } from '../hooks/useProfile';
import { useMe } from '../hooks/useMe';
import { splitMentions } from '../utils/mentions';

// A message or note with the people it tags picked out: "@handle" in bold color, tap to open their
// profile. The handles come from the tagged people's current profiles, so a tag follows a handle
// change; a message that tags no one is just its text.
export default function MentionText({ text, mentions, style }: {
  text: string;
  mentions?: string[];
  style?: StyleProp<TextStyle>;
}) {
  const me = useMe();
  const people = useProfiles(mentions ?? []).map(p => ({ uid: p.uid, handle: p.username }));
  if (!people.length) return <Text style={style}>{text}</Text>;
  return (
    <Text style={style}>
      {splitMentions(text, people).map((seg, i) => seg.uid ? (
        <Text
          key={i}
          style={{ fontFamily: Font.label, color: Colors.rust }}
          onPress={() => me?.openPerson(seg.uid as string, seg.text.slice(1))}
          accessibilityRole="link"
          accessibilityLabel={`View ${seg.text}'s profile`}
        >
          {seg.text}
        </Text>
      ) : seg.text)}
    </Text>
  );
}
