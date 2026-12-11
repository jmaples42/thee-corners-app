import React from 'react';
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { Colors } from '../theme/colors';
import { Font } from '../theme/typography';
import { Message, isTextMessage } from '../firebase/firestore';
import { useProfile } from '../hooks/useProfile';

// What a message or drop says, in a line, for a quote: the text, or for a drop its title and artist.
export function snippetOf(m: Message): string {
  if (isTextMessage(m)) return m.text;
  const { title, channel } = m.linkMeta;
  return channel ? `${title} · ${channel}` : title;
}

function Who({ uid, fallback }: { uid: string; fallback: string }) {
  const profile = useProfile(uid);
  return <Text style={rq.who} numberOfLines={1}>@{profile?.username ?? fallback}</Text>;
}

// The small quote above a reply. `original` is the message it answers, looked up in the thread:
// missing means it was deleted; `hidden` means it is from someone you blocked or a message you
// reported, so its words aren't shown.
export default function ReplyQuote({ original, hidden, onPress }: {
  original: Message | undefined;
  hidden?: boolean;
  onPress?: () => void;
}) {
  if (!original || hidden) {
    return (
      <View style={rq.box}>
        <Text style={rq.gone}>{original ? 'Hidden message' : 'The original message was deleted'}</Text>
      </View>
    );
  }
  return (
    <TouchableOpacity style={rq.box} onPress={onPress} activeOpacity={0.7} accessibilityRole="button" accessibilityLabel="Go to the message this answers">
      <Who uid={original.uid} fallback={original.username} />
      <Text style={rq.text} numberOfLines={2}>{snippetOf(original)}</Text>
    </TouchableOpacity>
  );
}

export const rq = StyleSheet.create({
  box: { borderLeftWidth: 2, borderLeftColor: Colors.rust, backgroundColor: Colors.cardBg, paddingVertical: 6, paddingHorizontal: 10, marginBottom: 6, alignSelf: 'flex-start', maxWidth: '100%' },
  who: { fontFamily: Font.label, fontSize: 12, color: Colors.amberText },
  text: { fontFamily: Font.body, fontSize: 14, lineHeight: 19, color: Colors.mutedText, marginTop: 1 },
  gone: { fontFamily: Font.body, fontSize: 14, color: Colors.mutedText, fontStyle: 'italic' },
});
