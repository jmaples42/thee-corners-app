import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  View, Text, Image, ScrollView, TouchableOpacity, Pressable, StyleSheet, SafeAreaView, ActivityIndicator, Alert,
  Animated, Easing, Dimensions, AccessibilityInfo, Share, Platform,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Colors } from '../theme/colors';
import { Font } from '../theme/typography';
import { track } from '../analytics/track';
import { db } from '../firebase/config';
import { CatalogAlbum, loadCatalog } from '../firebase/catalog';
import { addToCollection, removeFromCollection, setPersona } from '../firebase/profiles';
import { hideTaste, recordPick, resetTaste, subscribeToTaste, unhideTaste } from '../firebase/taste';
import { useCollection } from '../hooks/useCollection';
import {
  Hidden, HiddenKind, Lean, MIN_PICKS_FOR_TASTE, NO_HIDDEN, TastePicks, adventureOf, applyPick, choosePair, choosePrompt, gamePool, genreOptions, inGenre, pairKey, summarize, totalPicks,
} from '../utils/tasteGame';
import { ArtistList, makeAdventure } from '../utils/adventure';
import TasteMakerCard from '../components/TasteMakerCard';
import { MIN_PICKS_FOR_PERSONA, personaFor } from '../utils/persona';
import { tasteShareMessage, tasteShareUrl } from '../utils/tasteShare';
import { useProfile, primeProfile } from '../hooks/useProfile';
import { MIN_PICKS_FOR_SUGGESTIONS, enoughForSuggestions, suggest } from '../utils/recommend';
import topArtists from '../data/topArtists.json';
import type { AlbumSeed } from './CatalogAlbumScreen';

interface Props {
  uid: string;
  // Which side opens first: the game, or the page about your taste (from the profile).
  startOn?: 'play' | 'taste';
  onBack: () => void;
  onOpenAlbum: (album: AlbumSeed) => void;
}

const seedOf = (a: CatalogAlbum): AlbumSeed => ({ id: a.id, title: a.title, artist: a.artist, cover: a.cover });
// After a pick the other cover is swiped away and the chosen one comes to the middle, bigger, and stays
// there for a couple of seconds (long enough to read it, or add it to your collection) before the next pair.
const HOLD_MS = 1000;
const NEXT_PAIR_MS = 640 + HOLD_MS;
const PICKS_SHOWN = 5;
const promptKey = (uid: string) => `taste-game-prompt:${uid}`;
const deepKey = (uid: string) => `taste-game-deep:${uid}`;

export default function TasteGameScreen({ uid, startOn = 'play', onBack, onOpenAlbum }: Props) {
  const [view, setView] = useState<'play' | 'taste'>(startOn);
  const [catalog, setCatalog] = useState<CatalogAlbum[] | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [picks, setPicks] = useState<TastePicks | null>(null);
  const picksRef = useRef<TastePicks>({});
  // What you've taken off the taste page ("that's not me").
  const [hidden, setHidden] = useState<Hidden>(NO_HIDDEN);
  const [pair, setPair] = useState<[CatalogAlbum, CatalogAlbum] | null>(null);
  const [chosen, setChosen] = useState<string | null>(null);
  // Counts the pairs shown, so a card is always a fresh one even if an album comes straight back.
  const [round, setRound] = useState(0);
  // The taste page lists your best few albums; this opens the rest.
  const [allPicks, setAllPicks] = useState(false);
  // null = every album in the pool; otherwise only albums with this genre.
  const [genre, setGenre] = useState<string | null>(null);
  // false = the first 1,000 albums (the well-known ones); true = the whole catalog, deep cuts included.
  const [deep, setDeep] = useState(false);
  // The question above the pair; it changes each time the game is opened (see choosePrompt).
  const [prompt, setPrompt] = useState<string | null>(null);
  const [reduceMotion, setReduceMotion] = useState(false);
  const seen = useRef(new Set<string>());
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const collection = useCollection(uid);
  const owned = useMemo(() => new Set((collection ?? []).map(a => a.id)), [collection]);

  const loadAlbums = () => {
    setLoadFailed(false);
    loadCatalog(db).then(setCatalog).catch(() => setLoadFailed(true));
  };
  useEffect(loadAlbums, []);
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);
  useEffect(() => { AsyncStorage.getItem(deepKey(uid)).then(v => { if (v === '1') setDeep(true); }).catch(() => {}); }, [uid]);
  useEffect(() => { AccessibilityInfo.isReduceMotionEnabled().then(setReduceMotion).catch(() => {}); }, []);
  useEffect(() => {
    let alive = true;
    (async () => {
      let visits = 0;
      let last: string | null = null;
      try {
        const saved = JSON.parse((await AsyncStorage.getItem(promptKey(uid))) ?? 'null');
        if (saved) { visits = Number(saved.visits) || 0; last = typeof saved.last === 'string' ? saved.last : null; }
      } catch {}
      const next = choosePrompt(visits, last);
      if (alive) setPrompt(next);
      AsyncStorage.setItem(promptKey(uid), JSON.stringify({ visits: visits + 1, last: next })).catch(() => {});
    })();
    return () => { alive = false; };
  }, [uid]);

  // Your ranking, live. The first answer starts the game; later answers (e.g. our own saves coming
  // back) only refresh the numbers.
  useEffect(() => subscribeToTaste(db, uid, (p, h) => { picksRef.current = p; setPicks(p); setHidden(h); }, () => { setPicks(prev => prev ?? {}); }), [uid]);

  // The first 1,000 albums (or the whole catalog), narrowed to the chosen genre.
  const pool = useMemo(() => (deep ? catalog ?? [] : gamePool(catalog ?? [])), [catalog, deep]);
  const genres = useMemo(() => genreOptions(pool), [pool]);
  const playable = useMemo(() => inGenre(pool, genre), [pool, genre]);

  const chooseGenre = (g: string | null) => {
    if (g === genre) return;
    if (timer.current) clearTimeout(timer.current);   // a pair queued from the old genre
    setGenre(g);
  };

  const chooseDepth = (d: boolean) => {
    if (d === deep) return;
    if (timer.current) clearTimeout(timer.current);
    setGenre(null);   // the genres on offer differ between the two
    setDeep(d);
    AsyncStorage.setItem(deepKey(uid), d ? '1' : '0').catch(() => {});
  };

  const next = (avoid: string[] = []) => {
    if (!catalog) return;
    const p = choosePair(playable, picksRef.current, seen.current, avoid);
    if (p) seen.current.add(pairKey(p[0].id, p[1].id));
    setChosen(null);
    setRound(r => r + 1);
    setPair(p);
  };

  // Start (and restart whenever the genre changes) with a fresh pair.
  const ready = !!catalog && picks !== null;
  useEffect(() => {
    if (ready) next();
  }, [ready, genre, deep]);

  const pick = (winner: CatalogAlbum, loser: CatalogAlbum) => {
    if (chosen) return;
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    setChosen(winner.id);
    const before = picksRef.current;
    // Show the new ranking straight away; the save follows.
    const { winner: w, loser: l } = applyPick(before, winner.id, loser.id);
    picksRef.current = { ...before, [winner.id]: w, [loser.id]: l };
    setPicks(picksRef.current);
    const made = totalPicks(picksRef.current);
    if ([1, 10, 30, 100, 250, 500].includes(made)) track('taste_picks', { count: made });
    recordPick(db, uid, before, winner.id, loser.id)
      .catch(() => Alert.alert("Couldn't save that pick", 'Check your connection. Your ranking may be a little behind.'));
    timer.current = setTimeout(() => next([winner.id, loser.id]), NEXT_PAIR_MS);
  };

  const toggleOwned = (a: CatalogAlbum) => {
    const op = owned.has(a.id) ? removeFromCollection(db, uid, a.id) : addToCollection(db, uid, { id: a.id, title: a.title, artist: a.artist, cover: a.cover });
    op.catch(() => Alert.alert("Couldn't update your collection", 'Check your connection and try again.'));
  };

  const count = picks ? totalPicks(picks) : 0;
  const summary = useMemo(() => (catalog && picks ? summarize(catalog, picks, hidden) : null), [catalog, picks, hidden]);

  // How mainstream or adventurous your picks are (utils/adventure.ts).
  const score = useMemo(() => (catalog ? makeAdventure(catalog, topArtists as ArtistList) : null), [catalog]);
  const adventure = useMemo(() => (catalog && picks && score ? adventureOf(catalog, picks, score) : null), [catalog, picks, score]);

  // Albums to suggest, once there are enough picks. Albums you already own are left out as of when the page
  // opened (so adding one from the list doesn't make it vanish).
  const ownedWhenOpened = useMemo(() => owned, [view, collection === undefined]);
  const suggestions = useMemo(
    () => (view === 'taste' && catalog && picks && score && enoughForSuggestions(picks)
      ? suggest(catalog, picks, { hidden, owned: ownedWhenOpened, dismissed: new Set(hidden.albums), adventure, score })
      : []),
    [view, catalog, picks, score, hidden, ownedWhenOpened, adventure],
  );
  const notForMe = (albumId: string) => takeOff('albums', albumId);

  // Your Taste. Maker. persona (utils/persona.ts) and the card you can share.
  const persona = useMemo(() => (view === 'taste' && catalog && picks ? personaFor(catalog, picks, adventure) : null), [view, catalog, picks, adventure]);
  // Sharing sends a link to a page on the Corners site (utils/tasteShare.ts) that says who you are and shows
  // this snapshot, with a button to play it themselves.
  const me = useProfile(uid);
  // Your profile shows your persona, so keep the saved one in step with what this page shows.
  const savedPersona = useRef<string | null | undefined>(undefined);
  const savePersona = (id: string | null) => {
    if (!me) return;
    const current = savedPersona.current !== undefined ? savedPersona.current : (me.persona ?? null);
    if (id === current) return;
    savedPersona.current = id;
    if (id) track('persona_reached', { persona: id });
    setPersona(db, uid, id)
      .then(() => primeProfile({ ...me, persona: id ?? undefined }))
      .catch(() => { savedPersona.current = undefined; });
  };
  useEffect(() => {
    if (view === 'taste' && catalog && picks !== null) savePersona(persona?.persona.id ?? null);
  }, [view, catalog, picks, persona, me]);
  const shareCard = () => {
    if (!persona || !summary) return;
    const url = tasteShareUrl({
      personaId: persona.persona.id,
      from: me?.displayName || me?.username,
      genres: summary.genres.slice(0, 3).map(g => g.name),
      era: summary.decades[0]?.name,
      position: adventure ? adventure.position : null,
      albumId: summary.top[0]?.album.id,
    });
    const message = tasteShareMessage(persona.persona.name);
    // iOS takes the link on its own (so Messages shows a preview of the page); Android only takes text.
    Share.share(Platform.OS === 'ios' ? { message, url } : { message: `${message}\n${url}` }).catch(() => {});
  };

  const takeOff = (kind: HiddenKind, name: string) =>
    hideTaste(db, uid, kind, name).catch(() => Alert.alert("Couldn't remove that", 'Check your connection and try again.'));
  const bringBack = (kind: HiddenKind, name: string) =>
    unhideTaste(db, uid, kind, name).catch(() => Alert.alert("Couldn't bring that back", 'Check your connection and try again.'));

  const startOver = () => Alert.alert(
    'Start over?',
    'This clears your ranking and what it says about your taste. Your collection stays as it is.',
    [
      {
        text: 'Start over', style: 'destructive',
        onPress: () => {
          resetTaste(db, uid)
            .then(() => { savePersona(null); seen.current.clear(); setView('play'); setPair(null); picksRef.current = {}; setPicks({}); setHidden(NO_HIDDEN); setAllPicks(false); })
            .catch(() => Alert.alert("Couldn't start over", 'Check your connection and try again.'));
        },
      },
      { text: 'Cancel', style: 'cancel' },
    ],
  );

  return (
    <SafeAreaView style={s.container}>
      <View style={s.topBar}>
        <TouchableOpacity onPress={onBack} hitSlop={hit} accessibilityRole="button" accessibilityLabel="Back">
          <Text style={s.backText}>←</Text>
        </TouchableOpacity>
        <Text style={s.title}>TASTE. MAKER.</Text>
        <TouchableOpacity onPress={() => setView(v => (v === 'play' ? 'taste' : 'play'))} hitSlop={hit} accessibilityRole="button">
          <Text style={s.topLink}>{view === 'play' ? 'YOUR TASTE' : 'PLAY'}</Text>
        </TouchableOpacity>
      </View>

      {view === 'play' ? (
        <ScrollView contentContainerStyle={s.inner} showsVerticalScrollIndicator={false}>
          <View style={s.depthRow}>
            {[false, true].map(d => (
              <TouchableOpacity
                key={String(d)}
                style={[s.depthBtn, deep === d && s.depthBtnOn]}
                onPress={() => chooseDepth(d)}
                accessibilityRole="button"
                accessibilityState={{ selected: deep === d }}
              >
                <Text style={[s.depthText, deep === d && s.depthTextOn]}>{d ? 'WHOLE CATALOG' : 'TOP 1,000'}</Text>
              </TouchableOpacity>
            ))}
          </View>
          {genres.length > 0 ? (
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.chips} style={s.chipsScroll} keyboardShouldPersistTaps="handled">
              {[null, ...genres.map(g => g.name)].map(g => (
                <TouchableOpacity
                  key={g ?? 'all'}
                  style={[s.chip, genre === g && s.chipOn]}
                  onPress={() => chooseGenre(g)}
                  accessibilityRole="button"
                  accessibilityState={{ selected: genre === g }}
                >
                  <Text style={[s.chipText, genre === g && s.chipTextOn]}>{g ?? 'ALL'}</Text>
                </TouchableOpacity>
              ))}
            </ScrollView>
          ) : null}
          {loadFailed ? (
            <View style={s.center}>
              <Text style={s.empty}>Couldn't load the albums.</Text>
              <TouchableOpacity onPress={loadAlbums} style={s.outlineBtn} accessibilityRole="button"><Text style={s.outlineText}>TRY AGAIN</Text></TouchableOpacity>
            </View>
          ) : !pair ? (
            <View style={s.center}>{catalog && picks ? <Text style={s.empty}>Not enough albums to play yet.</Text> : <ActivityIndicator color={Colors.amber} />}</View>
          ) : (
            <>
              <Text style={s.prompt} accessibilityRole="header">{prompt ?? ' '}</Text>
              <View style={s.pairRow}>
                {pair.map((a, i) => {
                  const other = pair[1 - i];
                  const isChosen = chosen === a.id;
                  const role = !chosen ? 'idle' : isChosen ? 'won' : 'lost';
                  return (
                    <PairCard key={`${round}:${a.id}`} side={i as 0 | 1} role={role} reduceMotion={reduceMotion}>
                      <Pressable
                        onPress={() => pick(a, other)}
                        accessibilityRole="button"
                        accessibilityLabel={`Choose ${a.title} by ${a.artist}`}
                        style={[s.coverFrame, isChosen && s.coverChosen]}
                      >
                        {a.cover ? <Image source={{ uri: a.cover }} style={s.cover} /> : <View style={[s.cover, s.coverBlank]}><Text style={s.coverBlankText}>{a.title.slice(0, 1)}</Text></View>}
                      </Pressable>
                      <TouchableOpacity onPress={() => onOpenAlbum(seedOf(a))} accessibilityRole="button" accessibilityLabel={`Open ${a.title}`}>
                        <Text style={s.albumTitle} numberOfLines={2}>{a.title}</Text>
                        <Text style={s.albumMeta} numberOfLines={1}>{a.artist}{a.year ? ` · ${a.year}` : ''}</Text>
                      </TouchableOpacity>
                      <TouchableOpacity style={s.heartBtn} onPress={() => toggleOwned(a)} hitSlop={hit} accessibilityRole="button" accessibilityLabel={owned.has(a.id) ? `Remove ${a.title} from your collection` : `Add ${a.title} to your collection`}>
                        <Ionicons name={owned.has(a.id) ? 'heart' : 'heart-outline'} size={16} color={Colors.rust} />
                        <Text style={s.heartText}>{owned.has(a.id) ? 'IN COLLECTION' : 'ADD TO COLLECTION'}</Text>
                      </TouchableOpacity>
                    </PairCard>
                  );
                })}
              </View>

              <TouchableOpacity style={[s.outlineBtn, !!chosen && { opacity: 0 }]} onPress={() => next(pair.map(a => a.id))} disabled={!!chosen} accessibilityRole="button">
                <Text style={s.outlineText}>TWO NEW ALBUMS</Text>
              </TouchableOpacity>
              <Text style={[s.counter, !!chosen && { opacity: 0 }]}>
                {count === 0 ? 'Tap a cover to pick it.'
                  : count < MIN_PICKS_FOR_TASTE ? `${count} pick${count === 1 ? '' : 's'}. ${MIN_PICKS_FOR_TASTE - count} more and you can see your taste.`
                  : `${count} picks so far.`}
              </Text>
            </>
          )}
        </ScrollView>
      ) : (
        <ScrollView contentContainerStyle={s.inner} showsVerticalScrollIndicator={false}>
          {!summary || summary.picks < MIN_PICKS_FOR_TASTE ? (
            <View style={s.center}>
              <Text style={s.tasteHead}>Not enough yet.</Text>
              <Text style={s.empty}>Make {MIN_PICKS_FOR_TASTE - (summary?.picks ?? 0)} more pick{MIN_PICKS_FOR_TASTE - (summary?.picks ?? 0) === 1 ? '' : 's'} and this shows what you're drawn to.</Text>
              <TouchableOpacity onPress={() => setView('play')} style={s.outlineBtn} accessibilityRole="button"><Text style={s.outlineText}>KEEP PLAYING</Text></TouchableOpacity>
            </View>
          ) : (
            <>
              <Text style={s.tasteHead}>{headline(summary.genres[0]?.name, summary.decades[0]?.name)}</Text>
              <Text style={s.empty}>From {summary.picks} picks. The more you play, the sharper it gets.</Text>

              {persona ? (
                <>
                  <Text style={[s.sectionLabel, { marginTop: 32 }]}>YOUR TASTE MAKER</Text>
                  <TasteMakerCard
                    persona={persona.persona}
                    also={persona.also}
                    genres={summary.genres.slice(0, 3).map(g => g.name)}
                    era={summary.decades[0]?.name}
                    position={adventure ? adventure.position : null}
                    topAlbum={summary.top[0] ? { title: summary.top[0].album.title, artist: summary.top[0].album.artist, cover: summary.top[0].album.cover } : undefined}
                  />
                  <TouchableOpacity onPress={shareCard} style={s.outlineBtn} accessibilityRole="button" accessibilityLabel="Share your Taste Maker result">
                    <Text style={s.outlineText}>SHARE MY TASTE</Text>
                  </TouchableOpacity>
                </>
              ) : null}

              {adventure ? (
                <>
                  <Text style={[s.sectionLabel, { marginTop: 32 }]}>{persona ? 'CROWD-PLEASER OR DEEP DIVER' : 'WHAT KIND OF TASTE MAKER ARE YOU?'}</Text>
                  <View style={s.advTrack}>
                    <View style={[s.advDot, { left: `${Math.round(adventure.position * 100)}%` }]} />
                  </View>
                  <View style={s.advEnds}>
                    <Text style={s.advEnd}>CROWD-PLEASER</Text>
                    <Text style={s.advEnd}>DEEP DIVER</Text>
                  </View>
                  {adventure.mostMainstream ? (
                    <TouchableOpacity onPress={() => onOpenAlbum(seedOf(adventure.mostMainstream!))} accessibilityRole="button">
                      <Text style={s.advPick}>Most mainstream pick: <Text style={s.advPickName}>{adventure.mostMainstream.artist}, {adventure.mostMainstream.title}</Text></Text>
                    </TouchableOpacity>
                  ) : null}
                  {adventure.deepest ? (
                    <TouchableOpacity onPress={() => onOpenAlbum(seedOf(adventure.deepest!))} accessibilityRole="button">
                      <Text style={s.advPick}>Deepest cut: <Text style={s.advPickName}>{adventure.deepest.artist}, {adventure.deepest.title}</Text></Text>
                    </TouchableOpacity>
                  ) : null}
                  {!persona ? (
                    <Text style={[s.empty, { marginTop: 10 }]}>Keep going: at {MIN_PICKS_FOR_PERSONA} picks we'll tell you what kind of taste maker you are.</Text>
                  ) : null}
                  {!deep ? (
                    <TouchableOpacity onPress={() => { chooseDepth(true); setView('play'); }} style={s.outlineBtn} accessibilityRole="button">
                      <Text style={s.outlineText}>GO DEEPER</Text>
                    </TouchableOpacity>
                  ) : null}
                </>
              ) : null}

              <Text style={[s.sectionLabel, { marginTop: 32 }]}>ALBUMS YOU'D PROBABLY LIKE</Text>
              {!enoughForSuggestions(picks ?? {}) ? (
                <Text style={s.empty}>Make {MIN_PICKS_FOR_SUGGESTIONS - summary.picks} more pick{MIN_PICKS_FOR_SUGGESTIONS - summary.picks === 1 ? '' : 's'} and we'll start suggesting albums.</Text>
              ) : suggestions.length === 0 ? (
                <Text style={s.empty}>Nothing to suggest yet. A few more picks will give us something to go on.</Text>
              ) : suggestions.map(sg => (
                <TouchableOpacity key={sg.album.id} style={s.topRow} onPress={() => onOpenAlbum(seedOf(sg.album))} activeOpacity={0.75} accessibilityRole="button">
                  {sg.album.cover ? <Image source={{ uri: sg.album.cover }} style={s.topCover} /> : <View style={[s.topCover, s.coverBlank]} />}
                  <View style={{ flex: 1 }}>
                    <Text style={s.albumTitle} numberOfLines={1}>{sg.album.title}</Text>
                    <Text style={s.albumMeta} numberOfLines={1}>{sg.album.artist}{sg.album.year ? ` · ${sg.album.year}` : ''}</Text>
                    <Text style={s.topPicked} numberOfLines={2}>{sg.because}</Text>
                    <TouchableOpacity onPress={() => notForMe(sg.album.id)} hitSlop={hit} style={s.notForMe} accessibilityRole="button" accessibilityLabel={`Not for me: ${sg.album.title}`}>
                      <Text style={s.notForMeText}>NOT FOR ME</Text>
                    </TouchableOpacity>
                  </View>
                  <TouchableOpacity onPress={() => toggleOwned(sg.album)} hitSlop={hit} accessibilityRole="button" accessibilityLabel={owned.has(sg.album.id) ? `Remove ${sg.album.title} from your collection` : `Add ${sg.album.title} to your collection`}>
                    <Ionicons name={owned.has(sg.album.id) ? 'heart' : 'heart-outline'} size={22} color={Colors.rust} />
                  </TouchableOpacity>
                </TouchableOpacity>
              ))}

              <Text style={[s.sectionLabel, { marginTop: 32 }]}>YOUR TOP ALBUMS</Text>
              {(allPicks ? summary.top : summary.top.slice(0, PICKS_SHOWN)).map((t, i) => (
                <TouchableOpacity key={t.album.id} style={s.topRow} onPress={() => onOpenAlbum(seedOf(t.album))} activeOpacity={0.75} accessibilityRole="button">
                  <Text style={s.topRank}>{i + 1}</Text>
                  {t.album.cover ? <Image source={{ uri: t.album.cover }} style={s.topCover} /> : <View style={[s.topCover, s.coverBlank]} />}
                  <View style={{ flex: 1 }}>
                    <Text style={s.albumTitle} numberOfLines={1}>{t.album.title}</Text>
                    <Text style={s.albumMeta} numberOfLines={1}>{t.album.artist}{t.album.year ? ` · ${t.album.year}` : ''}</Text>
                    <Text style={s.topPicked}>Picked {t.wins} of {t.wins + t.losses} time{t.wins + t.losses === 1 ? '' : 's'}</Text>
                  </View>
                  <TouchableOpacity onPress={() => toggleOwned(t.album)} hitSlop={hit} accessibilityRole="button" accessibilityLabel={owned.has(t.album.id) ? `Remove ${t.album.title} from your collection` : `Add ${t.album.title} to your collection`}>
                    <Ionicons name={owned.has(t.album.id) ? 'heart' : 'heart-outline'} size={22} color={Colors.rust} />
                  </TouchableOpacity>
                </TouchableOpacity>
              ))}
              {summary.top.length > PICKS_SHOWN ? (
                <TouchableOpacity onPress={() => setAllPicks(v => !v)} hitSlop={hit} style={s.moreBtn} accessibilityRole="button">
                  <Text style={s.moreText}>{allPicks ? 'SHOW LESS' : `SEE ALL MY ${summary.top.length} PICKS`}</Text>
                </TouchableOpacity>
              ) : null}

              <LeanSection title="YOUR TOP GENRES" kind="genres" rows={summary.genres} removed={hidden.genres} onRemove={takeOff} onRestore={bringBack} />
              <LeanSection title="YOUR TOP ERAS" kind="eras" rows={summary.decades} removed={hidden.eras} onRemove={takeOff} onRestore={bringBack} />
              <LeanSection title="YOUR TOP ARTISTS" kind="artists" rows={summary.artists} removed={hidden.artists} onRemove={takeOff} onRestore={bringBack} countStyle />
              <LeanSection title="LABELS YOU LEAN TO" kind="labels" rows={summary.labels} removed={hidden.labels} onRemove={takeOff} onRestore={bringBack} />
              {summary.genres.length + summary.decades.length + summary.artists.length + summary.labels.length === 0 ? (
                <Text style={[s.empty, { marginTop: 28 }]}>No clear pattern yet. A few more picks will show one.</Text>
              ) : null}
            </>
          )}
          {count > 0 ? (
            <TouchableOpacity onPress={startOver} style={s.resetBtn} accessibilityRole="button"><Text style={s.resetText}>START OVER</Text></TouchableOpacity>
          ) : null}
        </ScrollView>
      )}
    </SafeAreaView>
  );
}

// One of the two covers. It slides in when the pair appears; the one you pick moves to the middle and
// grows, the other is swiped off its own side of the screen. With "reduce motion" on, they only fade.
const OFFSCREEN = Dimensions.get('window').width;
const COL_W = (OFFSCREEN - 40 - 16) / 2;   // the screen's 20pt margins and the 16pt gap between the covers
const WIN_SCALE = 1.6;
function PairCard({ side, role, reduceMotion, children }: { side: 0 | 1; role: 'idle' | 'won' | 'lost'; reduceMotion: boolean; children: React.ReactNode }) {
  const enter = useRef(new Animated.Value(0)).current;   // 0 just arrived, 1 settled
  const pop = useRef(new Animated.Value(0)).current;     // the pick coming forward
  const out = useRef(new Animated.Value(0)).current;     // the other one leaving
  const [height, setHeight] = useState(0);
  useEffect(() => {
    Animated.timing(enter, { toValue: 1, duration: reduceMotion ? 120 : 300, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
  }, []);
  useEffect(() => {
    if (role === 'won') Animated.timing(pop, { toValue: 1, duration: reduceMotion ? 0 : 480, easing: Easing.out(Easing.back(1.1)), useNativeDriver: true }).start();
    if (role === 'lost') Animated.timing(out, { toValue: 1, duration: reduceMotion ? 200 : 340, easing: Easing.in(Easing.cubic), useNativeDriver: true }).start();
  }, [role]);
  const dir = side === 0 ? -1 : 1;
  const m = reduceMotion ? 0 : 1;
  const translateX = Animated.add(
    enter.interpolate({ inputRange: [0, 1], outputRange: [dir * 40 * m, 0] }),
    Animated.add(
      out.interpolate({ inputRange: [0, 1], outputRange: [0, dir * OFFSCREEN * m] }),
      pop.interpolate({ inputRange: [0, 1], outputRange: [0, -dir * ((COL_W + 16) / 2) * m] }),
    ),
  );
  const scale = Animated.multiply(
    pop.interpolate({ inputRange: [0, 1], outputRange: [1, 1 + (WIN_SCALE - 1) * m] }),
    out.interpolate({ inputRange: [0, 1], outputRange: [1, 1 - 0.1 * m] }),
  );
  return (
    <Animated.View
      onLayout={e => setHeight(e.nativeEvent.layout.height)}
      style={[
        s.col,
        {
          zIndex: role === 'won' ? 2 : 1,
          opacity: Animated.multiply(enter, out.interpolate({ inputRange: [0, 1], outputRange: [1, 0] })),
          transform: [
            { translateX },
            // grows downward: its top edge stays put, so it doesn't cover the question above
            { translateY: pop.interpolate({ inputRange: [0, 1], outputRange: [0, ((WIN_SCALE - 1) * height / 2) * m] }) },
            { rotate: out.interpolate({ inputRange: [0, 1], outputRange: ['0deg', `${dir * 14 * m}deg`] }) },
            { scale },
          ],
        },
      ]}
    >
      {children}
    </Animated.View>
  );
}

function headline(genre?: string, decade?: string) {
  if (genre && decade) return `You keep reaching for ${genre} and the ${decade}.`;
  if (genre) return `You keep reaching for ${genre}.`;
  if (decade) return `You keep reaching for the ${decade}.`;
  return 'Your taste is still taking shape.';
}

// One list on the taste page: how often each won when it came up, each with an × to take it off ("that's
// not me"; the next one moves up). What you've removed sits underneath, a tap away from coming back.
function LeanSection({ title, kind, rows, removed, onRemove, onRestore, countStyle }: {
  title: string; kind: HiddenKind; rows: Lean[]; removed: string[];
  onRemove: (kind: HiddenKind, name: string) => void; onRestore: (kind: HiddenKind, name: string) => void;
  countStyle?: boolean;
}) {
  if (rows.length === 0 && removed.length === 0) return null;
  return (
    <>
      <Text style={[s.sectionLabel, { marginTop: 32 }]}>{title}</Text>
      {rows.map(r => (
        <Bar
          key={r.name}
          name={r.name}
          rate={r.winRate}
          detail={countStyle ? `picked ${r.wins} of ${r.appearances} times` : `picked ${Math.round(r.winRate * 100)}% of the time`}
          onRemove={() => onRemove(kind, r.name)}
        />
      ))}
      {rows.length === 0 ? <Text style={s.empty}>Nothing left here yet.</Text> : null}
      {removed.length > 0 ? (
        <View style={s.removedWrap}>
          <Text style={s.removedLabel}>REMOVED</Text>
          {removed.map(name => (
            <TouchableOpacity key={name} style={s.removedChip} onPress={() => onRestore(kind, name)} hitSlop={hit} accessibilityRole="button" accessibilityLabel={`Bring back ${name}`}>
              <Text style={s.removedText} numberOfLines={1}>{name}</Text>
              <Ionicons name="add" size={14} color={Colors.mutedText} />
            </TouchableOpacity>
          ))}
        </View>
      ) : null}
    </>
  );
}

// How often albums from this group won when they came up, as a bar, with an × to take it off the page.
function Bar({ name, rate, detail, onRemove }: { name: string; rate: number; detail: string; onRemove: () => void }) {
  const pct = Math.round(rate * 100);
  return (
    <View style={s.barRow}>
      <View style={s.barHead}>
        <Text style={s.barName} numberOfLines={1}>{name}</Text>
        <Text style={s.barPct}>{detail}</Text>
        <TouchableOpacity onPress={onRemove} hitSlop={hit} style={s.barX} accessibilityRole="button" accessibilityLabel={`Remove ${name} from your taste`}>
          <Ionicons name="close" size={18} color={Colors.mutedText} />
        </TouchableOpacity>
      </View>
      <View style={s.barTrack}><View style={[s.barFill, { width: `${pct}%` }]} /></View>
    </View>
  );
}

const hit = { top: 12, bottom: 12, left: 12, right: 12 };

const s = StyleSheet.create({
  container: { flex: 1, backgroundColor: Colors.background },
  topBar: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingHorizontal: 20, paddingVertical: 14, borderBottomWidth: 1, borderBottomColor: Colors.border,
  },
  backText: { fontSize: 22, color: Colors.cream },
  title: { fontFamily: Font.label, fontSize: 13, color: Colors.cream, letterSpacing: 2 },
  topLink: { fontFamily: Font.label, fontSize: 12, color: Colors.rust, letterSpacing: 1 },
  inner: { paddingHorizontal: 20, paddingTop: 28, paddingBottom: 56 },
  chipsScroll: { marginHorizontal: -20, marginBottom: 22, flexGrow: 0 },
  chips: { paddingHorizontal: 20, gap: 8 },
  depthRow: { flexDirection: 'row', marginBottom: 14 },
  depthBtn: { borderBottomWidth: 2, borderBottomColor: 'transparent', paddingVertical: 6, marginRight: 22 },
  depthBtnOn: { borderBottomColor: Colors.rust },
  depthText: { fontFamily: Font.label, fontSize: 12, color: Colors.mutedText, letterSpacing: 1 },
  depthTextOn: { color: Colors.cream },
  advTrack: { marginTop: 6, height: 6, backgroundColor: Colors.darkBrown, marginHorizontal: 9, justifyContent: 'center' },
  advDot: { position: 'absolute', width: 18, height: 18, borderRadius: 9, backgroundColor: Colors.rust, marginLeft: -9, top: -6 },
  advEnds: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 14, marginBottom: 14 },
  advEnd: { fontFamily: Font.label, fontSize: 11, color: Colors.mutedText, letterSpacing: 1 },
  advPick: { fontFamily: Font.body, fontSize: 14, color: Colors.mutedText, lineHeight: 21, marginTop: 4 },
  advPickName: { color: Colors.cream },
  chip: { borderWidth: 1, borderColor: Colors.border, paddingVertical: 8, paddingHorizontal: 12 },
  chipOn: { backgroundColor: Colors.rust, borderColor: Colors.rust },
  chipText: { fontFamily: Font.label, fontSize: 12, color: Colors.mutedText, letterSpacing: 0.5 },
  chipTextOn: { color: Colors.onRust },
  center: { alignItems: 'flex-start', paddingTop: 24 },
  prompt: { fontFamily: Font.display, fontSize: 26, color: Colors.cream, marginBottom: 22 },
  pairRow: { flexDirection: 'row', gap: 16 },
  col: { flex: 1 },
  coverFrame: { aspectRatio: 1, borderWidth: 3, borderColor: 'transparent', marginBottom: 10 },
  coverChosen: { borderColor: Colors.rust },
  cover: { width: '100%', height: '100%', backgroundColor: Colors.darkBrown },
  coverBlank: { alignItems: 'center', justifyContent: 'center' },
  coverBlankText: { fontFamily: Font.display, fontSize: 40, color: Colors.mutedText },
  albumTitle: { fontFamily: Font.label, fontSize: 14, color: Colors.cream, lineHeight: 19 },
  albumMeta: { fontFamily: Font.body, fontSize: 13, color: Colors.mutedText, marginTop: 2 },
  heartBtn: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 10 },
  heartText: { fontFamily: Font.label, fontSize: 11, color: Colors.rust, letterSpacing: 0.5 },
  outlineBtn: { alignSelf: 'center', marginTop: 32, borderWidth: 1, borderColor: Colors.border, paddingVertical: 14, paddingHorizontal: 26 },
  outlineText: { fontFamily: Font.label, fontSize: 13, color: Colors.cream, letterSpacing: 1 },
  counter: { fontFamily: Font.body, fontSize: 14, color: Colors.mutedText, textAlign: 'center', marginTop: 18 },
  empty: { fontFamily: Font.body, fontSize: 15, color: Colors.mutedText, lineHeight: 22 },
  tasteHead: { fontFamily: Font.display, fontSize: 26, color: Colors.cream, lineHeight: 32, marginBottom: 10 },
  sectionLabel: { fontFamily: Font.label, fontSize: 12, color: Colors.amberText, letterSpacing: 1, marginBottom: 14 },
  topRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 8 },
  topRank: { width: 20, fontFamily: Font.label, fontSize: 14, color: Colors.mutedText, textAlign: 'right' },
  topCover: { width: 56, height: 56, backgroundColor: Colors.darkBrown },
  moreBtn: { alignSelf: 'flex-start', marginTop: 10 },
  moreText: { fontFamily: Font.label, fontSize: 12, color: Colors.rust, letterSpacing: 1 },
  notForMe: { alignSelf: 'flex-start', marginTop: 6 },
  notForMeText: { fontFamily: Font.label, fontSize: 11, color: Colors.mutedText, letterSpacing: 1 },
  topPicked: { fontFamily: Font.label, fontSize: 11, color: Colors.amberText, letterSpacing: 0.5, marginTop: 3 },
  barRow: { marginBottom: 14 },
  barHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 },
  barName: { flex: 1, fontFamily: Font.label, fontSize: 14, color: Colors.cream, marginRight: 12 },
  barPct: { fontFamily: Font.body, fontSize: 13, color: Colors.mutedText },
  barX: { marginLeft: 10 },
  removedWrap: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8, marginTop: 4 },
  removedLabel: { fontFamily: Font.label, fontSize: 11, color: Colors.mutedText, letterSpacing: 1, marginRight: 4 },
  removedChip: { flexDirection: 'row', alignItems: 'center', gap: 4, borderWidth: 1, borderColor: Colors.border, borderStyle: 'dashed', paddingVertical: 5, paddingHorizontal: 9, maxWidth: 220 },
  removedText: { fontFamily: Font.body, fontSize: 13, color: Colors.mutedText, textDecorationLine: 'line-through' },
  barTrack: { height: 8, backgroundColor: Colors.darkBrown },
  barFill: { height: 8, backgroundColor: Colors.rust },
  resetBtn: { alignSelf: 'center', marginTop: 48, paddingVertical: 12, paddingHorizontal: 8 },
  resetText: { fontFamily: Font.label, fontSize: 12, color: Colors.mutedText, letterSpacing: 1 },
});
