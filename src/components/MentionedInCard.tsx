import React from 'react';
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { Colors } from '../theme/colors';
import { Font } from '../theme/typography';
import Avatar from './Avatar';
import MentionText from './MentionText';
import { useProfile } from '../hooks/useProfile';
import { Message, isTextMessage } from '../firebase/firestore';

function timeAgo(ts: number) {
  const d = Date.now() - ts;
  if (d < 3600000) return `${Math.max(1, Math.floor(d / 60000))}m ago`;
  if (d < 86400000) return `${Math.floor(d / 3600000)}h ago`;
  return `${Math.floor(d / 86400000)}d ago`;
}

// One message or drop that tags you, as a row in "Your mentions": who said it, in which corner,
// and what it said (for a drop, the title it shared too). Tap to open that corner.
export default function MentionedInCard({ message, cornerName, onOpen }: {
  message: Message;
  cornerName: string;
  onOpen: () => void;
}) {
  const author = useProfile(message.uid);
  const handle = author?.username ?? message.username;
  const drop = isTextMessage(message) ? null : message.linkMeta;
  return (
    <TouchableOpacity style={mc.card} onPress={onOpen} activeOpacity={0.75} accessibilityRole="button" accessibilityLabel={`Open ${cornerName}, where @${handle} tagged you`}>
      <Text style={mc.where} numberOfLines={1}>IN {cornerName.toUpperCase()} · {timeAgo(message.createdAt).toUpperCase()}</Text>
      <View style={mc.header}>
        <View style={mc.avatar}>
          <Avatar uid={message.uid} name={handle} avatar={author?.avatar} size={32} />
        </View>
        <Text style={mc.handle}>@{handle}</Text>
      </View>
      {drop ? <Text style={mc.drop} numberOfLines={1}>♪ {drop.title}</Text> : null}
      <MentionText text={message.text} mentions={message.mentions} style={mc.text} />
    </TouchableOpacity>
  );
}

const mc = StyleSheet.create({
  card: { paddingHorizontal: 20, paddingTop: 16, paddingBottom: 14 },
  where: { fontFamily: Font.label, fontSize: 12, color: Colors.amberText, letterSpacing: 1, marginBottom: 8 },
  header: { flexDirection: 'row', alignItems: 'center', marginBottom: 6 },
  avatar: { marginRight: 10 },
  handle: { fontFamily: Font.label, fontSize: 13, color: Colors.cream },
  drop: { fontFamily: Font.body, fontSize: 14, color: Colors.mutedText, marginBottom: 4 },
  text: { fontFamily: Font.body, fontSize: 16, color: Colors.cream, lineHeight: 24, opacity: 0.92 },
});
