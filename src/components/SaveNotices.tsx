import React, { useEffect, useState } from 'react';
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { Colors } from '../theme/colors';
import { Font } from '../theme/typography';
import { SaveNotice, subscribeToNotices, markNoticesSeen } from '../firebase/saves';
import { saveDate } from './SaveRow';

const SHOWN = 5;

export const noticeTitle = (n: SaveNotice) =>
  `${n.count > 1 ? `${n.count} people` : 'Someone'} saved your ${n.what === 'take' ? 'take' : 'drop'}`;

// Your activity: "Someone saved your drop". The server writes these and never says who. New ones get a
// dot until you've seen them here; tapping one opens the Corner it was in (if you're still in it).
export default function SaveNotices({ uid, onOpen, style }: {
  uid: string;
  onOpen: (cornerId: string) => void;
  style?: object;
}) {
  const [notices, setNotices] = useState<SaveNotice[] | null>(null);
  const [all, setAll] = useState(false);
  useEffect(() => subscribeToNotices(uid, setNotices), [uid]);
  // Seen once they've been on screen; the dots stay for this visit.
  const [unseen, setUnseen] = useState<Set<string>>(new Set());
  useEffect(() => {
    if (!notices) return;
    const fresh = notices.filter(n => !n.seen);
    if (!fresh.length) return;
    setUnseen(prev => new Set([...prev, ...fresh.map(n => n.id)]));
    const t = setTimeout(() => markNoticesSeen(uid, fresh), 1500);
    return () => clearTimeout(t);
  }, [notices, uid]);

  if (!notices || notices.length === 0) return null;
  const shown = all ? notices : notices.slice(0, SHOWN);
  return (
    <View style={style}>
      <Text style={s.label}>ACTIVITY</Text>
      {shown.map(n => (
        <TouchableOpacity key={n.id} style={s.row} onPress={() => onOpen(n.cornerId)} activeOpacity={0.75} accessibilityRole="button" accessibilityLabel={`${noticeTitle(n)}: ${n.label}`}>
          <View style={[s.dot, !unseen.has(n.id) && s.dotOff]} />
          <View style={{ flex: 1 }}>
            <Text style={s.title}>{noticeTitle(n)}</Text>
            <Text style={s.what} numberOfLines={2}>{n.what === 'take' ? `“${n.label}”` : n.label}</Text>
            <Text style={s.when}>{saveDate(n.updatedAt)}</Text>
          </View>
        </TouchableOpacity>
      ))}
      {notices.length > SHOWN ? (
        <TouchableOpacity onPress={() => setAll(v => !v)} hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }} style={s.more} accessibilityRole="button">
          <Text style={s.moreText}>{all ? 'SHOW LESS' : `SEE ALL ${notices.length}`}</Text>
        </TouchableOpacity>
      ) : null}
    </View>
  );
}

const s = StyleSheet.create({
  label: { fontFamily: Font.label, fontSize: 12, color: Colors.amberText, letterSpacing: 1, marginBottom: 6 },
  row: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: Colors.border },
  dot: { width: 8, height: 8, borderRadius: 4, backgroundColor: Colors.rust, marginTop: 6 },
  dotOff: { backgroundColor: 'transparent' },
  title: { fontFamily: Font.strong, fontSize: 15, color: Colors.cream },
  what: { fontFamily: Font.body, fontSize: 14, color: Colors.cream, opacity: 0.85, marginTop: 2, lineHeight: 20 },
  when: { fontFamily: Font.label, fontSize: 11, color: Colors.mutedText, letterSpacing: 1, marginTop: 4 },
  more: { alignSelf: 'flex-start', marginTop: 14 },
  moreText: { fontFamily: Font.label, fontSize: 12, color: Colors.rust, letterSpacing: 1 },
});
