import React from 'react';
import { View, Text, Image, TouchableOpacity, StyleSheet, Alert, Linking } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Colors } from '../theme/colors';
import { Font } from '../theme/typography';
import { useProfile } from '../hooks/useProfile';
import { useMe } from '../hooks/useMe';
import { SaveKind } from '../firebase/saves';
import { Corner, Release, getCorner, getRelease } from '../firebase/firestore';
import type { AlbumSeed } from '../screens/CatalogAlbumScreen';

// One saved thing, as My Saves and profiles show it:
//   From @twangilicious on Dec 15, 2025
//   Waylon Jennings - Waymore Blues
//   DROP
export interface SaveRowItem {
  id: string;
  kind: SaveKind;
  // Who it came from (a handle, or "New Releases"); absent for a private Corner's drop seen by others.
  from?: string;
  fromUid?: string;
  // When it was posted, or (with saved: true) when it was saved.
  date?: number;
  saved?: boolean;
  title?: string;
  artist?: string;
  text?: string;
  cover?: string;
  link?: string;
  albumId?: string;
  releaseId?: string;
  cornerId?: string;
}

export const KIND_LABEL: Record<SaveKind, string> = { drop: 'DROP', release: 'NEW RELEASE', take: 'TAKE' };

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const saveDate = (ms: number) => {
  const d = new Date(ms);
  return `${MONTHS[d.getMonth()]} ${d.getDate()}, ${d.getFullYear()}`;
};

// What tapping a saved thing does: a drop plays (or opens the album's page), a release opens its page,
// a take opens the Corner it was said in, if you can still get in.
export function useOpenSave(onOpenRelease: (r: Release) => void, onOpenCorner?: (c: Corner) => void, onOpenAlbum?: (a: AlbumSeed) => void) {
  const me = useMe();
  const openAlbum = onOpenAlbum ?? me?.openAlbum;
  return async (item: SaveRowItem) => {
    if (item.kind === 'release' && item.releaseId) {
      const release = await getRelease(item.releaseId).catch(() => null);
      if (release) onOpenRelease(release);
      else Alert.alert('Not available', "That release isn't on Corners anymore.");
    } else if (item.kind === 'drop') {
      if (item.albumId) openAlbum?.({ id: item.albumId, title: item.title ?? '', artist: item.artist ?? '', cover: item.cover });
      else if (item.link) Linking.openURL(item.link).catch(() => {});
    } else if (item.kind === 'take' && item.cornerId && onOpenCorner) {
      const corner = await getCorner(item.cornerId);
      if (corner) onOpenCorner(corner);
      else Alert.alert('Not available', "You're not in that Corner anymore, so the conversation is closed to you. Your save stays here.");
    }
  };
}

export default function SaveRow({ item, onPress, onRemove }: {
  item: SaveRowItem;
  onPress?: () => void;
  // Your own list: the filled bookmark takes it out.
  onRemove?: () => void;
}) {
  const me = useMe();
  const person = useProfile(item.fromUid ?? '');
  const fromPerson = !!item.fromUid;
  const name = fromPerson ? `@${person?.username ?? item.from ?? ''}` : item.from;
  const when = item.date ? saveDate(item.date) : '';
  const line = !when ? '' : name ? ` on ${when}` : item.saved ? `Saved ${when}` : when;
  const isTake = item.kind === 'take';
  const title = item.artist && !isTake ? `${item.artist} - ${item.title ?? ''}` : item.title ?? '';
  const label = isTake ? `Take from ${name ?? 'someone'}: ${item.text ?? ''}` : `${KIND_LABEL[item.kind]}: ${title}${name ? `, from ${name}` : ''}`;

  const confirmRemove = () => onRemove && Alert.alert('Remove from My Saves?', undefined, [
    { text: 'Remove', style: 'destructive', onPress: onRemove },
    { text: 'Cancel', style: 'cancel' },
  ]);

  return (
    <TouchableOpacity style={s.row} onPress={onPress} disabled={!onPress} activeOpacity={0.75} accessibilityRole="button" accessibilityLabel={label}>
      {isTake ? (
        <View style={[s.cover, s.quoteBox]}><Text style={s.quoteMark}>“</Text></View>
      ) : item.cover ? (
        <Image source={{ uri: item.cover }} style={s.cover} />
      ) : (
        <View style={[s.cover, s.quoteBox]}><Ionicons name="musical-notes" size={20} color={Colors.olive} /></View>
      )}
      <View style={s.body}>
        <Text style={s.from} numberOfLines={1}>
          {name ? (
            <>
              From{' '}
              <Text
                style={fromPerson ? s.fromLink : s.fromName}
                onPress={fromPerson && me ? () => me.openPerson(item.fromUid!, item.from) : undefined}
                suppressHighlighting
              >{name}</Text>
              {line}
            </>
          ) : line}
        </Text>
        {isTake ? (
          <Text style={s.take} numberOfLines={4}>“{item.text}”</Text>
        ) : (
          <Text style={s.title} numberOfLines={2}>{title}</Text>
        )}
        {isTake && item.title ? <Text style={s.about} numberOfLines={1}>on {item.title}{item.artist ? ` · ${item.artist}` : ''}</Text> : null}
        <Text style={s.tag}>{KIND_LABEL[item.kind]}</Text>
      </View>
      {onRemove ? (
        <TouchableOpacity onPress={confirmRemove} hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }} accessibilityRole="button" accessibilityLabel="Remove from My Saves">
          <Ionicons name="bookmark" size={18} color={Colors.rust} />
        </TouchableOpacity>
      ) : null}
    </TouchableOpacity>
  );
}

const s = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'flex-start', paddingVertical: 14, borderBottomWidth: 1, borderBottomColor: Colors.border, gap: 12 },
  cover: { width: 52, height: 52, backgroundColor: Colors.cardBg },
  quoteBox: { alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: Colors.border },
  quoteMark: { fontFamily: Font.display, fontSize: 34, color: Colors.rust, marginTop: 8 },
  body: { flex: 1 },
  from: { fontFamily: Font.body, fontSize: 13, color: Colors.mutedText, marginBottom: 4 },
  fromLink: { fontFamily: Font.strong, color: Colors.rust },
  fromName: { fontFamily: Font.strong, color: Colors.cream },
  title: { fontFamily: Font.body, fontSize: 16, lineHeight: 22, color: Colors.cream },
  take: { fontFamily: Font.body, fontSize: 16, lineHeight: 23, color: Colors.cream, fontStyle: 'italic' },
  about: { fontFamily: Font.body, fontSize: 13, color: Colors.mutedText, marginTop: 4 },
  tag: { fontFamily: Font.label, fontSize: 11, color: Colors.amberText, letterSpacing: 1, marginTop: 6 },
});
