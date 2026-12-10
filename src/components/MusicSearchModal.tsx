import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Modal, View, Text, TextInput, Image, TouchableOpacity, FlatList, StyleSheet, SafeAreaView,
  ActivityIndicator, KeyboardAvoidingView, Platform,
} from 'react-native';
import { Colors } from '../theme/colors';
import { Font } from '../theme/typography';
import { avatarSymbol } from '../theme/avatar';
import { ArtistHit, AlbumHit, searchArtists, searchAlbums } from '../utils/musicSearch';
import { db } from '../firebase/config';
import { CatalogAlbum, loadCatalog } from '../firebase/catalog';
import { searchCatalog, albumKey } from '../utils/catalogSearch';
import { suggestAlbum, loadMySuggestions, suggestionKey } from '../firebase/suggestions';

type Props =
  | {
      mode: 'artist';
      visible: boolean;
      onClose: () => void;
      // Artists already pinned: shown, but not pickable again.
      takenIds: string[];
      onPick: (artist: ArtistHit) => void;
    }
  | {
      mode: 'album';
      visible: boolean;
      onClose: () => void;
      // Albums already in the collection.
      takenIds: string[];
      // Who is asking: lets results that aren't in the catalog be suggested for it.
      uid?: string;
      // Resolves once saved. The sheet stays open so several albums can be added in one visit.
      onPick: (album: AlbumHit) => Promise<void>;
    };

type Hit = (ArtistHit | AlbumHit) & { id: string };

// What the list shows: section headings, one-line notes, and the records themselves.
type Row =
  | { key: string; type: 'header'; label: string }
  | { key: string; type: 'note'; text: string; busy?: boolean }
  | { key: string; type: 'hit'; hit: Hit; inCatalog: boolean };

const fromCatalog = (a: CatalogAlbum): AlbumHit => ({ id: a.id, title: a.title, artist: a.artist, cover: a.cover, year: a.year });

// One search sheet for both jobs: pick one of your four favorite artists (closes on pick), or add
// albums to your collection (stays open, rows flip to ADDED). For albums, Corners' own catalog of
// classic records is searched first (instantly, on the phone) and the wider Deezer catalogue fills
// in below it; with nothing typed the classics are listed to browse. Artists come from Deezer.
export default function MusicSearchModal(props: Props) {
  const { mode, visible, onClose, takenIds } = props;
  const [text, setText] = useState('');
  const [hits, setHits] = useState<Hit[] | null>(null);   // null = nothing searched yet
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);  // album id being saved
  const [added, setAdded] = useState<string[]>([]);       // added during this visit
  const latest = useRef(0);
  // Corners' classics. [] if they can't be loaded (e.g. offline): the sheet then just uses Deezer.
  const [catalog, setCatalog] = useState<CatalogAlbum[]>([]);
  // Suggestion keys already sent (loaded when the sheet opens, added to as you tap SUGGEST).
  const [suggested, setSuggested] = useState<Set<string>>(new Set());
  const [suggesting, setSuggesting] = useState<string | null>(null);
  const uid = props.mode === 'album' ? props.uid : undefined;

  // A fresh sheet every time it opens.
  useEffect(() => {
    if (visible) { setText(''); setHits(null); setFailed(false); setAdded([]); setBusy(null); }
  }, [visible]);

  useEffect(() => {
    if (!visible || mode !== 'album') return;
    let live = true;
    loadCatalog(db).then(c => { if (live) setCatalog(c); }).catch(() => {});
    if (uid) loadMySuggestions(db, uid).then(s => { if (live) setSuggested(s); }).catch(() => {});
    return () => { live = false; };
  }, [visible, mode, uid]);

  // Search 350ms after typing stops; a slower earlier answer never overwrites a newer one.
  useEffect(() => {
    const term = text.trim();
    if (!term) { setHits(null); setLoading(false); setFailed(false); return; }
    setLoading(true);
    const id = ++latest.current;
    const t = setTimeout(async () => {
      const r = mode === 'artist' ? await searchArtists(term) : await searchAlbums(term);
      if (id !== latest.current) return;
      setLoading(false);
      setFailed(r === null);
      setHits(r ?? []);
    }, 350);
    return () => clearTimeout(t);
  }, [text, mode]);

  const isTaken = (id: string) => takenIds.includes(id) || added.includes(id);

  const term = text.trim();
  // Typed something but no answer yet (the 350ms wait counts too).
  const searching = loading || hits === null;
  const rows = useMemo<Row[]>(() => {
    const hit = (h: Hit, inCatalog = false): Row => ({ key: h.id, type: 'hit', hit: h, inCatalog });
    if (mode === 'artist') {
      if (!term) return [{ key: 'hint', type: 'note', text: 'Type an artist to pin to your profile.' }];
      if (searching) return [{ key: 'busy', type: 'note', text: 'Searching…', busy: true }];
      if (failed) return [{ key: 'fail', type: 'note', text: "Couldn't search just now. Check your connection and try again." }];
      if (hits && hits.length === 0) return [{ key: 'none', type: 'note', text: `Nothing found for "${term}". Try fewer words.` }];
      return (hits ?? []).map(h => hit(h));
    }

    // Albums. Nothing typed: browse the classics, famous first.
    if (!term) {
      if (!catalog.length) return [{ key: 'hint', type: 'note', text: 'Search for an album or an artist. Tap a result to add it to your collection; add as many as you like.' }];
      return [
        { key: 'h-classics', type: 'header', label: 'CORNERS CATALOG' },
        ...catalog.map(a => hit(fromCatalog(a), true)),
      ];
    }
    const out: Row[] = [];
    const classics = searchCatalog(catalog, term);
    if (classics.length) {
      out.push({ key: 'h-classics', type: 'header', label: 'CORNERS CATALOG' });
      classics.forEach(a => out.push(hit(fromCatalog(a), true)));
    }
    const have = new Set(classics.map(a => albumKey(a.title, a.artist)));
    const more = ((hits ?? []) as AlbumHit[]).filter(h => !have.has(albumKey(h.title, h.artist)));
    if (searching) {
      out.push({ key: 'busy', type: 'note', text: classics.length ? 'Searching for more…' : 'Searching…', busy: true });
    } else if (failed) {
      out.push({ key: 'fail', type: 'note', text: "Couldn't search beyond the classics just now. Check your connection." });
    } else {
      if (more.length) {
        if (classics.length) out.push({ key: 'h-more', type: 'header', label: 'MORE RESULTS' });
        more.forEach(h => out.push(hit(h)));
      }
      if (!classics.length && !more.length) out.push({ key: 'none', type: 'note', text: `Nothing found for "${term}". Try fewer words.` });
    }
    return out;
  }, [mode, term, catalog, hits, loading, failed]);

  // Only results from outside the catalog can be suggested; a catalog album is already there.
  const suggest = async (h: AlbumHit) => {
    if (!uid || suggesting) return;
    setSuggesting(h.id);
    try {
      const key = await suggestAlbum(db, uid, h);
      setSuggested(s => new Set(s).add(key));
    } catch {
      // Stays tappable; nothing else to say.
    } finally {
      setSuggesting(null);
    }
  };

  const pick = async (h: Hit, inCatalog: boolean) => {
    if (isTaken(h.id) || busy) return;
    if (props.mode === 'artist') {
      props.onPick(h as ArtistHit);
      return;
    }
    setBusy(h.id);
    try {
      await props.onPick(h as AlbumHit);
      setAdded(a => [...a, h.id]);
      // An album the catalog doesn't have is quietly suggested for it too (the same private note the
      // SUGGEST link sends), so what people collect reaches the catalog editor without another tap.
      const album = h as AlbumHit;
      if (uid && !inCatalog && album.kind !== 'single') {
        suggestAlbum(db, uid, album)
          .then(key => setSuggested(set => new Set(set).add(key)))
          .catch(() => {});   // best effort: adding to the collection already worked
      }
    } catch {
      // The caller says why; the row just stays tappable.
    } finally {
      setBusy(null);
    }
  };

  const title = mode === 'artist' ? 'Pick an artist' : 'Add albums';
  const placeholder = mode === 'artist' ? 'Search for an artist' : 'Search for an album or an artist';

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <SafeAreaView style={s.container}>
        <View style={s.topBar}>
          <View style={{ width: 60 }} />
          <Text style={s.topTitle}>{title}</Text>
          <TouchableOpacity onPress={onClose} hitSlop={hit} style={{ width: 60, alignItems: 'flex-end' }}>
            <Text style={s.done}>{mode === 'album' && added.length ? 'DONE' : 'CLOSE'}</Text>
          </TouchableOpacity>
        </View>

        <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1 }}>
          <View style={s.searchWrap}>
            <TextInput
              style={s.input}
              value={text}
              onChangeText={setText}
              placeholder={placeholder}
              placeholderTextColor={Colors.mutedText}
              autoFocus
              autoCorrect={false}
              autoCapitalize="none"
              returnKeyType="search"
              clearButtonMode="while-editing"
            />
          </View>

          <FlatList
            data={rows}
            keyExtractor={r => r.key}
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode="on-drag"
            initialNumToRender={14}
            windowSize={7}
            renderItem={({ item: r }) => {
              if (r.type === 'header') return <Text style={s.header}>{r.label}</Text>;
              if (r.type === 'note') {
                return (
                  <View style={s.noteRow}>
                    {r.busy ? <ActivityIndicator color={Colors.amber} style={{ marginRight: 10 }} /> : null}
                    <Text style={s.noteText}>{r.text}</Text>
                  </View>
                );
              }
              const item = r.hit;
              const taken = isTaken(item.id);
              const isAlbum = 'title' in item;
              const name = isAlbum ? (item as AlbumHit).title : (item as ArtistHit).name;
              const sub = isAlbum
                ? [(item as AlbumHit).artist, (item as AlbumHit).year, (item as AlbumHit).kind?.toUpperCase()].filter(Boolean).join(' · ')
                : undefined;
              const img = isAlbum ? (item as AlbumHit).cover : (item as ArtistHit).image;
              return (
                <TouchableOpacity
                  style={[s.row, taken && s.rowTaken]}
                  onPress={() => pick(item, r.inCatalog)}
                  disabled={taken}
                  accessibilityRole="button"
                  accessibilityLabel={taken ? `${name}, already ${mode === 'artist' ? 'pinned' : 'added'}` : `${mode === 'artist' ? 'Pick' : 'Add'} ${name}`}
                >
                  {img ? (
                    <Image source={{ uri: img }} style={s.thumb} />
                  ) : (
                    <View style={[s.thumb, s.thumbEmpty]}>
                      <Text style={s.thumbText} maxFontSizeMultiplier={1}>{avatarSymbol(name)}</Text>
                    </View>
                  )}
                  <View style={{ flex: 1 }}>
                    <Text style={s.rowName} numberOfLines={1}>{name}</Text>
                    {sub ? <Text style={s.rowSub} numberOfLines={1}>{sub}</Text> : null}
                    {isAlbum && !r.inCatalog && uid && (item as AlbumHit).kind !== 'single' ? (() => {
                      const done = suggested.has(suggestionKey((item as AlbumHit).title, (item as AlbumHit).artist, item.id));
                      return (
                        <TouchableOpacity
                          onPress={() => suggest(item as AlbumHit)}
                          disabled={done || suggesting === item.id}
                          hitSlop={{ top: 8, bottom: 8, left: 4, right: 24 }}
                          accessibilityRole="button"
                          accessibilityLabel={done ? `${name} suggested for the catalog` : `Suggest ${name} for the catalog`}
                        >
                          <Text style={[s.suggest, done && s.suggestDone]}>
                            {done ? 'SUGGESTED FOR THE CATALOG ✓' : suggesting === item.id ? 'SENDING…' : 'SUGGEST FOR THE CATALOG'}
                          </Text>
                        </TouchableOpacity>
                      );
                    })() : null}
                  </View>
                  {busy === item.id ? (
                    <ActivityIndicator color={Colors.rust} />
                  ) : (
                    <Text style={[s.rowAction, taken && s.rowActionTaken]}>
                      {taken ? (mode === 'artist' ? 'PINNED' : 'ADDED ✓') : mode === 'artist' ? 'PICK' : '+ ADD'}
                    </Text>
                  )}
                </TouchableOpacity>
              );
            }}
          />
        </KeyboardAvoidingView>
      </SafeAreaView>
    </Modal>
  );
}

const hit = { top: 12, bottom: 12, left: 12, right: 12 };

const s = StyleSheet.create({
  container: { flex: 1, backgroundColor: Colors.background },
  topBar: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingHorizontal: 20, paddingVertical: 14,
    borderBottomWidth: 1, borderBottomColor: Colors.border,
  },
  topTitle: { fontFamily: Font.display, fontSize: 16, color: Colors.cream },
  done: { fontFamily: Font.label, fontSize: 14, color: Colors.rust, letterSpacing: 1 },
  searchWrap: { paddingHorizontal: 20, paddingTop: 16, paddingBottom: 8 },
  input: {
    fontFamily: Font.body, fontSize: 17, color: Colors.cream, backgroundColor: Colors.cardBg,
    borderWidth: 1, borderColor: Colors.border, paddingHorizontal: 14, paddingVertical: 12,
  },
  header: { fontFamily: Font.label, fontSize: 12, color: Colors.amberText, letterSpacing: 1, paddingHorizontal: 20, paddingTop: 16, paddingBottom: 8 },
  noteRow: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 20, paddingVertical: 16 },
  noteText: { flex: 1, fontFamily: Font.body, fontSize: 15, lineHeight: 22, color: Colors.mutedText },
  row: {
    flexDirection: 'row', alignItems: 'center', gap: 14,
    paddingHorizontal: 20, paddingVertical: 10,
    borderBottomWidth: 1, borderBottomColor: Colors.border,
  },
  rowTaken: { opacity: 0.55 },
  thumb: { width: 52, height: 52, backgroundColor: Colors.darkBrown },
  thumbEmpty: { alignItems: 'center', justifyContent: 'center' },
  thumbText: { fontFamily: Font.display, fontSize: 20, color: Colors.mutedText },
  rowName: { fontFamily: Font.label, fontSize: 16, color: Colors.cream },
  rowSub: { fontFamily: Font.body, fontSize: 14, color: Colors.mutedText, marginTop: 2 },
  suggest: { fontFamily: Font.label, fontSize: 11, color: Colors.amberText, letterSpacing: 1, marginTop: 6 },
  suggestDone: { color: Colors.mutedText },
  rowAction: { fontFamily: Font.label, fontSize: 12, color: Colors.rust, letterSpacing: 1 },
  rowActionTaken: { color: Colors.mutedText },
});
