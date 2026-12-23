import React, { useState } from 'react';
import { View, Text, FlatList, TouchableOpacity, StyleSheet, SafeAreaView, Alert } from 'react-native';
import { Colors } from '../theme/colors';
import { Font } from '../theme/typography';
import { Corner, Release } from '../firebase/firestore';
import { Save, SaveKind, unsave } from '../firebase/saves';
import { useMySaves } from '../hooks/useMySaves';
import { useBlocked } from '../hooks/useBlocked';
import SaveRow, { SaveRowItem, useOpenSave } from '../components/SaveRow';

export type SaveFilter = 'all' | SaveKind;

const FILTERS: { key: SaveFilter; label: string }[] = [
  { key: 'all', label: 'ALL' },
  { key: 'drop', label: 'DROPS' },
  { key: 'release', label: 'RELEASES' },
  { key: 'take', label: 'TAKES' },
];

const EMPTY: Record<SaveFilter, string> = {
  all: 'Tap SAVE on a drop, the bookmark on a new release, or hold a take in a Corner, to keep it here.',
  drop: 'Tap SAVE on a drop in a Corner (yours too) to keep it here.',
  release: 'Tap the bookmark on any new release to keep it here.',
  take: 'Hold a take in a Corner and choose Save to keep it here. Only you see your saved takes.',
};

export const saveToRow = (s: Save): SaveRowItem => ({
  id: s.id, kind: s.kind, from: s.from, fromUid: s.fromUid, date: s.postedAt,
  title: s.title, artist: s.artist, text: s.text, cover: s.cover, link: s.link,
  albumId: s.albumId, releaseId: s.releaseId, cornerId: s.cornerId,
});

// Everything you've saved: drops, new releases and takes, newest first. Yours alone, though your saved
// drops and releases also show on your profile to others (see functions/saves.js).
export default function MySavesScreen({ currentUid, initialFilter = 'all', onBack, onOpenRelease, onOpenCorner }: {
  currentUid: string;
  initialFilter?: SaveFilter;
  onBack: () => void;
  onOpenRelease: (release: Release) => void;
  onOpenCorner: (corner: Corner) => void;
}) {
  const [filter, setFilter] = useState<SaveFilter>(initialFilter);
  const { saves, loaded } = useMySaves(currentUid);
  const blocked = useBlocked(currentUid);
  const open = useOpenSave(onOpenRelease, onOpenCorner);
  const visible = saves.filter(s => !(s.fromUid && blocked.has(s.fromUid)));
  const shown = filter === 'all' ? visible : visible.filter(s => s.kind === filter);
  const remove = (id: string) => unsave(currentUid, id).catch(() => Alert.alert("Couldn't remove it", 'Check your connection and try again.'));

  return (
    <SafeAreaView style={s.container}>
      <View style={s.header}>
        <TouchableOpacity onPress={onBack} hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }} accessibilityLabel="Back">
          <Text style={s.backText}>←</Text>
        </TouchableOpacity>
        <Text style={s.title}>My Saves</Text>
        <View style={{ width: 22 }} />
      </View>

      <View style={s.chips}>
        {FILTERS.map(f => {
          const on = f.key === filter;
          return (
            <TouchableOpacity
              key={f.key}
              style={[s.chip, on && s.chipOn]}
              onPress={() => setFilter(f.key)}
              accessibilityRole="button"
              accessibilityState={{ selected: on }}
            >
              <Text style={[s.chipText, on && s.chipTextOn]}>{f.label}</Text>
            </TouchableOpacity>
          );
        })}
      </View>

      <FlatList
        data={shown}
        keyExtractor={i => i.id}
        renderItem={({ item }) => {
          const row = saveToRow(item);
          const tappable = item.kind !== 'take' || !!item.cornerId;
          return <SaveRow item={row} onPress={tappable ? () => open(row) : undefined} onRemove={() => remove(item.id)} />;
        }}
        contentContainerStyle={s.list}
        showsVerticalScrollIndicator={false}
        ListEmptyComponent={
          loaded ? (
            <View style={s.empty}>
              <Text style={s.emptyTitle}>Nothing saved yet.</Text>
              <Text style={s.emptyBody}>{EMPTY[filter]}</Text>
            </View>
          ) : null
        }
      />
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  container: { flex: 1, backgroundColor: Colors.background },
  header: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingHorizontal: 20, paddingVertical: 14, borderBottomWidth: 1, borderBottomColor: Colors.border,
  },
  backText: { fontSize: 22, color: Colors.cream },
  title: { fontFamily: Font.display, fontSize: 20, color: Colors.cream },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, paddingHorizontal: 20, paddingTop: 16, paddingBottom: 4 },
  chip: { borderWidth: 1, borderColor: Colors.border, paddingVertical: 8, paddingHorizontal: 12 },
  chipOn: { borderColor: Colors.rust, backgroundColor: Colors.rust },
  chipText: { fontFamily: Font.label, fontSize: 12, color: Colors.cream, letterSpacing: 1 },
  chipTextOn: { color: Colors.onRust },
  list: { paddingHorizontal: 20, paddingBottom: 100 },
  empty: { paddingTop: 48, alignItems: 'center', paddingHorizontal: 12 },
  emptyTitle: { fontFamily: Font.display, fontSize: 20, color: Colors.cream, marginBottom: 8 },
  emptyBody: { fontFamily: Font.body, fontSize: 15, color: Colors.mutedText, textAlign: 'center', lineHeight: 22 },
});
