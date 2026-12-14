import React, { useEffect, useMemo, useState } from 'react';
import {
  View, Text, Image, Modal, ScrollView, TextInput, TouchableOpacity, TouchableWithoutFeedback, StyleSheet,
  KeyboardAvoidingView, Platform,
} from 'react-native';
import { Colors } from '../theme/colors';
import { Font } from '../theme/typography';
import { db } from '../firebase/config';
import { CatalogAlbum, loadCatalog } from '../firebase/catalog';
import { searchCatalog } from '../utils/catalogSearch';

// "Which album?": Corners' own catalog, searched on the phone as you type. Used to attach an album to a take.
export default function AlbumPickerSheet({ visible, onPick, onDismiss }: {
  visible: boolean;
  onPick: (album: CatalogAlbum) => void;
  onDismiss: () => void;
}) {
  const [catalog, setCatalog] = useState<CatalogAlbum[]>([]);
  const [query, setQuery] = useState('');
  useEffect(() => {
    if (!visible) { setQuery(''); return; }
    let live = true;
    loadCatalog(db).then(c => { if (live) setCatalog(c); }).catch(() => {});
    return () => { live = false; };
  }, [visible]);
  const results = useMemo(() => searchCatalog(catalog, query, 8), [catalog, query]);

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onDismiss}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1 }}>
        <TouchableWithoutFeedback onPress={onDismiss}>
          <View style={s.backdrop}>
            <TouchableWithoutFeedback>
              <View style={s.sheet} accessibilityViewIsModal>
                <View style={s.grabber} />
                <Text style={s.title} maxFontSizeMultiplier={1.3}>Your take on which album?</Text>
                <TextInput
                  style={s.input}
                  value={query}
                  onChangeText={setQuery}
                  placeholder="Album or artist..."
                  placeholderTextColor={Colors.mutedText}
                  autoFocus
                  autoCorrect={false}
                  returnKeyType="search"
                />
                <ScrollView style={s.list} keyboardShouldPersistTaps="handled">
                  {query.trim() !== '' && results.length === 0 ? <Text style={s.empty}>Not in the catalog.</Text> : null}
                  {results.map(a => (
                    <TouchableOpacity key={a.id} style={s.row} onPress={() => onPick(a)} activeOpacity={0.7} accessibilityRole="button" accessibilityLabel={`${a.title} by ${a.artist}`}>
                      {a.cover ? <Image source={{ uri: a.cover }} style={s.cover} /> : <View style={s.cover} />}
                      <View style={s.meta}>
                        <Text style={s.rowTitle} numberOfLines={2}>{a.title}</Text>
                        <Text style={s.rowArtist} numberOfLines={1}>{a.artist}{a.year ? `  ·  ${a.year}` : ''}</Text>
                      </View>
                    </TouchableOpacity>
                  ))}
                </ScrollView>
                <TouchableOpacity style={s.cancel} onPress={onDismiss} accessibilityRole="button">
                  <Text style={s.cancelText} maxFontSizeMultiplier={1.3}>Cancel</Text>
                </TouchableOpacity>
              </View>
            </TouchableWithoutFeedback>
          </View>
        </TouchableWithoutFeedback>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const s = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(26,18,14,0.45)', justifyContent: 'flex-end' },
  sheet: {
    backgroundColor: Colors.background, borderTopLeftRadius: 24, borderTopRightRadius: 24,
    paddingHorizontal: 24, paddingTop: 12, paddingBottom: 24, borderTopWidth: 1, borderColor: Colors.border,
    maxHeight: '80%',
  },
  grabber: { width: 40, height: 4, borderRadius: 2, backgroundColor: Colors.border, marginBottom: 16, alignSelf: 'center' },
  title: { fontFamily: Font.display, fontSize: 22, color: Colors.cream, marginBottom: 12 },
  input: {
    paddingHorizontal: 12, paddingVertical: 10, fontFamily: Font.body, fontSize: 16, color: Colors.cream,
    backgroundColor: Colors.cardBg, borderWidth: 1, borderColor: Colors.border, marginBottom: 8,
  },
  list: { flexGrow: 0 },
  empty: { fontFamily: Font.body, fontSize: 15, color: Colors.mutedText, paddingVertical: 12 },
  row: { flexDirection: 'row', alignItems: 'center', paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: Colors.border },
  cover: { width: 48, height: 48, backgroundColor: Colors.darkBrown, marginRight: 12 },
  meta: { flex: 1 },
  rowTitle: { fontFamily: Font.body, fontSize: 16, color: Colors.cream },
  rowArtist: { fontFamily: Font.body, fontSize: 14, color: Colors.mutedText, marginTop: 2 },
  cancel: { paddingVertical: 14, alignItems: 'center', marginTop: 4 },
  cancelText: { fontFamily: Font.label, fontSize: 14, color: Colors.mutedText },
});
