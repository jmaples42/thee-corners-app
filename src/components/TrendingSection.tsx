import React, { useEffect, useMemo, useState } from 'react';
import { View, Text, Image, ScrollView, TouchableOpacity, StyleSheet, useWindowDimensions } from 'react-native';
import { useMe } from '../hooks/useMe';
import HotTakePlayer from './HotTakePlayer';
import { Colors } from '../theme/colors';
import { Font } from '../theme/typography';
import { track } from '../analytics/track';
import {
  Corner, Trends, TrendDrop, TrendNudge, TrendTake, getCorner,
  subscribeToTrends, subscribeToCornerTopDrops, subscribeToMyTrendNudge,
} from '../firebase/firestore';
import { reportKey } from '../firebase/reports';
import { useReported } from '../hooks/useReported';
import { useBlocked } from '../hooks/useBlocked';
import type { AlbumSeed } from '../screens/CatalogAlbumScreen';

const TOP_DROPS = 5;
const TOP_ARTISTS = 6;   // two rows of three
const TAKES = 3;

const inCorners = (n: number) => `IN ${n} CORNERS`;
const initials = (name: string) => name.split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0].toUpperCase()).join('');

// What a drop shares, as one line: "Album: Artist - Title" or "Link: Title".
function dropLine(d: TrendDrop): { label: string; title: string; cover?: string } {
  if (d.album) return { label: 'Album', title: `${d.album.artist} - ${d.album.title}`, cover: d.album.cover };
  const m = d.linkMeta;
  if (m?.source === 'corners') return { label: 'Album', title: m.channel ? `${m.channel} - ${m.title}` : m.title, cover: m.thumbnail };
  return { label: 'Link', title: m?.title || d.link || '', cover: m?.thumbnail };
}

interface Props {
  currentUid: string;
  myCorners: Corner[];
  onOpenCorner: (corner: Corner) => void;
  onOpenAlbum: (album: AlbumSeed) => void;
}

/**
 * TRENDING IN CORNERS (artists, topics, top drops, albums, sounds) and then HOT TAKES from public Corners. Counts are of Corners,
 * never people, and a private Corner's drops only reach its own members (see functions/trendsCore.js).
 * Hidden entirely while there is nothing to show.
 */
export default function TrendingSection({ currentUid, myCorners, onOpenCorner, onOpenAlbum }: Props) {
  const [trends, setTrends] = useState<Trends | null>(null);
  const [nudge, setNudge] = useState<TrendNudge | null>(null);
  const [dropsByCorner, setDropsByCorner] = useState<Record<string, TrendDrop[]>>({});
  const reported = useReported(currentUid);
  const blocked = useBlocked(currentUid);
  const me = useMe();
  const [takeIdx, setTakeIdx] = useState(0);
  // Three artists to a row, filling the width between the section's 20pt margins.
  const { width } = useWindowDimensions();
  const tile = Math.floor((width - 40 - 2 * 12) / 3);

  useEffect(() => subscribeToTrends(setTrends), []);
  useEffect(() => subscribeToMyTrendNudge(currentUid, setNudge), [currentUid]);
  const cornerIds = myCorners.map(c => c.id).sort().join(',');
  useEffect(() => {
    const ids = cornerIds ? cornerIds.split(',') : [];
    const unsubs = ids.map(id => subscribeToCornerTopDrops(id, d => setDropsByCorner(prev => ({ ...prev, [id]: d }))));
    return () => unsubs.forEach(u => u());
  }, [cornerIds]);

  const cornerById = useMemo(() => new Map(myCorners.map(c => [c.id, c])), [myCorners]);

  // Your Corners' best drops and public Corners' best, together; nothing from people you blocked or reported.
  const drops = useMemo(() => {
    const seen = new Set<string>();
    return [...(trends?.publicDrops ?? []), ...Object.values(dropsByCorner).flat()]
      .filter(d => {
        const key = `${d.cornerId}/${d.postId}`;
        if (seen.has(key)) return false;
        seen.add(key);
        return d.uid === currentUid || (!blocked.has(d.uid) && !reported.has(reportKey('post', d.cornerId, d.postId)));
      })
      .sort((a, b) => b.score - a.score || b.createdAt - a.createdAt)
      .slice(0, TOP_DROPS);
  }, [trends, dropsByCorner, blocked, reported, currentUid]);

  const albums = trends?.albums ?? [];
  const artists = (trends?.artists ?? []).slice(0, TOP_ARTISTS);
  // Summaries written before sounds had their own list kept them under topics, marked with a kind.
  const topics = (trends?.topics ?? []).filter(t => !t.kind);
  const sounds = trends?.sounds ?? (trends?.topics ?? []).filter(t => t.kind);
  // Hot takes from public Corners, without people you blocked or things you reported.
  const takes = (trends?.publicTakes ?? []).filter(t =>
    !t.uid || t.uid === currentUid || (!blocked.has(t.uid) && !(t.cornerId && reported.has(reportKey('post', t.cornerId, t.postId)))))
    .slice(0, TAKES);
  const currentTake = takes[takeIdx] ?? takes[0];
  const hasTrends = !!nudge || albums.length > 0 || artists.length > 0 || drops.length > 0 || topics.length > 0 || sounds.length > 0;
  if (!hasTrends && !takes.length) return null;

  const openPerson = (t: TrendTake) => {
    if (!t.uid) return;
    track('trend_tapped', { kind: 'take_person' });
    me?.openPerson(t.uid, t.username);
  };
  const openTakeCorner = async (t: TrendTake) => {
    if (!t.cornerId) return;
    track('trend_tapped', { kind: 'take_corner' });
    const corner = cornerById.get(t.cornerId) ?? (await getCorner(t.cornerId));
    if (corner) onOpenCorner(corner);
  };

  const openDrop = async (d: TrendDrop) => {
    track('trend_tapped', { kind: 'drop' });
    const corner = cornerById.get(d.cornerId) ?? (await getCorner(d.cornerId));
    if (corner) onOpenCorner(corner);
  };
  const openAlbum = (a: AlbumSeed, kind: string) => {
    track('trend_tapped', { kind });
    onOpenAlbum(a);
  };

  return (
    <>
      {hasTrends && (
        <View style={s.section}>
          <Text style={s.sectionLabel}>TRENDING IN CORNERS</Text>
          <Text style={s.intro}>This week, counted across Corners. Something shows once it's in {trends?.minCorners ?? 3} or more, and private Corners stay private.</Text>

          {nudge && (
            <TouchableOpacity
              style={s.nudge}
              activeOpacity={0.75}
              disabled={!nudge.albumId}
              onPress={() => nudge.albumId && openAlbum({ id: nudge.albumId, title: nudge.title, artist: nudge.artist ?? '', cover: nudge.cover }, 'nudge')}
              accessibilityRole={nudge.albumId ? 'button' : undefined}
            >
              {nudge.cover ? <Image source={{ uri: nudge.cover }} style={s.nudgeCover} /> : null}
              <Text style={s.nudgeText}>
                Your drop of <Text style={s.strong}>{nudge.title}</Text> is trending in {nudge.corners} Corners.
              </Text>
            </TouchableOpacity>
          )}

          {artists.length > 0 && (
            <>
              <Text style={s.subLabel}>ARTISTS</Text>
              <View style={s.artistGrid}>
                {artists.map(a => (
                  <View key={a.name} style={[s.artistTile, { width: tile }]} accessible accessibilityLabel={a.name}>
                    {a.cover ? (
                      <Image source={{ uri: a.cover }} style={{ width: tile, height: tile, backgroundColor: Colors.cardBg }} />
                    ) : (
                      <View style={[s.artistBlank, { width: tile, height: tile }]}>
                        <Text style={s.artistInitials}>{initials(a.name)}</Text>
                      </View>
                    )}
                    <Text style={s.artistName} numberOfLines={2}>{a.name}</Text>
                  </View>
                ))}
              </View>
            </>
          )}

          {topics.length > 0 && (
            <>
              <Text style={s.subLabel}>TOPICS</Text>
              <View style={s.chips}>
                {topics.map(t => (
                  <View key={t.name} style={s.chip}>
                    <Text style={s.chipText}>{t.name}</Text>
                    <Text style={s.chipCount}>{t.corners}</Text>
                  </View>
                ))}
              </View>
            </>
          )}

          {drops.length > 0 && (
            <>
              <Text style={s.subLabel}>TOP DROPS</Text>
              {drops.map(d => {
                const line = dropLine(d);
                const cornerName = cornerById.get(d.cornerId)?.name ?? d.cornerName ?? 'a Corner';
                return (
                  <TouchableOpacity key={`${d.cornerId}/${d.postId}`} style={s.dropRow} activeOpacity={0.75} onPress={() => openDrop(d)} accessibilityRole="button">
                    {line.cover ? <Image source={{ uri: line.cover }} style={s.dropCover} /> : null}
                    <View style={{ flex: 1 }}>
                      <Text style={s.dropText} numberOfLines={2}>
                        <Text style={s.dropLabel}>{line.label}: </Text>{line.title}
                      </Text>
                      <Text style={s.dropMeta} numberOfLines={2}>
                        In <Text style={s.strong}>{cornerName}</Text> @{d.username}  ·  {d.score} {d.score === 1 ? 'person' : 'people'} responded
                      </Text>
                    </View>
                  </TouchableOpacity>
                );
              })}
            </>
          )}

          {albums.length > 0 && (
            <>
              <Text style={s.subLabel}>ALBUMS</Text>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.albumRow}>
                {albums.map(a => (
                  <TouchableOpacity
                    key={a.id}
                    style={s.albumTile}
                    activeOpacity={0.75}
                    onPress={() => openAlbum({ id: a.id, title: a.title, artist: a.artist, cover: a.cover }, 'album')}
                    accessibilityRole="button"
                    accessibilityLabel={`${a.title} by ${a.artist}, in ${a.corners} Corners`}
                  >
                    {a.cover ? <Image source={{ uri: a.cover }} style={s.albumCover} /> : <View style={s.albumCover} />}
                    <Text style={s.albumTitle} numberOfLines={2}>{a.title}</Text>
                    <Text style={s.albumArtist} numberOfLines={1}>{a.artist}</Text>
                    <Text style={s.count}>{inCorners(a.corners)}</Text>
                  </TouchableOpacity>
                ))}
              </ScrollView>
            </>
          )}

          {sounds.length > 0 && (
            <>
              <Text style={s.subLabel}>SOUNDS</Text>
              <View style={s.chips}>
                {sounds.map(t => (
                  <View key={`${t.kind}:${t.name}`} style={s.chip}>
                    <Text style={s.chipText}>{t.name}</Text>
                    <Text style={s.chipCount}>{t.corners}</Text>
                  </View>
                ))}
              </View>
            </>
          )}
        </View>
      )}

      {takes.length > 0 && (
        <View style={s.section}>
          <Text style={s.takesTitle}>Hot Takes</Text>
          <Text style={s.takesSub}>From the public corners</Text>
          <View style={s.take}>
            <HotTakePlayer texts={takes.map(t => t.text)} onIndex={setTakeIdx} />
            {currentTake && (
              <Text style={s.takeBy}>
                {'\u2014'}{currentTake.uid ? (
                  <Text style={s.link} onPress={() => openPerson(currentTake)} accessibilityRole="link">@{currentTake.username}</Text>
                ) : <Text style={s.strong}>@{currentTake.username}</Text>}
                {currentTake.cornerName ? ' in ' : ''}
                {currentTake.cornerName ? (currentTake.cornerId ? (
                  <Text style={s.link} onPress={() => openTakeCorner(currentTake)} accessibilityRole="link">{currentTake.cornerName}</Text>
                ) : <Text style={s.strong}>{currentTake.cornerName}</Text>) : null}
              </Text>
            )}
            {takes.length > 1 && (
              <View style={s.dots}>
                {takes.map((t, i) => <View key={t.postId} style={[s.dot, i === takeIdx && s.dotOn]} />)}
              </View>
            )}
          </View>
        </View>
      )}
    </>
  );
}

const s = StyleSheet.create({
  section: {
    paddingHorizontal: 20, paddingTop: 18, paddingBottom: 16,
    borderBottomWidth: 1, borderBottomColor: Colors.border,
  },
  sectionLabel: { fontFamily: Font.label, fontSize: 12, color: Colors.amberText, letterSpacing: 1 },
  intro: { fontFamily: Font.body, fontSize: 13, color: Colors.mutedText, lineHeight: 18, marginTop: 4 },
  subLabel: { fontFamily: Font.label, fontSize: 11, color: Colors.mutedText, letterSpacing: 1, marginTop: 18, marginBottom: 8 },
  strong: { fontFamily: Font.strong, color: Colors.cream },
  nudge: {
    flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: 12,
    borderWidth: 1, borderColor: Colors.rust, backgroundColor: Colors.cardBg, padding: 12,
  },
  nudgeCover: { width: 40, height: 40, backgroundColor: Colors.background },
  nudgeText: { flex: 1, fontFamily: Font.body, fontSize: 15, color: Colors.cream, lineHeight: 21 },
  albumRow: { gap: 12, paddingRight: 20 },
  albumTile: { width: 112 },
  albumCover: { width: 112, height: 112, backgroundColor: Colors.cardBg },
  albumTitle: { fontFamily: Font.strong, fontSize: 14, color: Colors.cream, marginTop: 6, lineHeight: 18 },
  albumArtist: { fontFamily: Font.body, fontSize: 13, color: Colors.mutedText, marginTop: 1 },
  count: { fontFamily: Font.label, fontSize: 11, color: Colors.olive, letterSpacing: 1, marginTop: 4 },
  artistGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 12, rowGap: 14 },
  artistTile: {},
  artistBlank: { backgroundColor: Colors.cardBg, alignItems: 'center', justifyContent: 'center' },
  artistInitials: { fontFamily: Font.display, fontSize: 28, color: Colors.mutedText },
  artistName: { fontFamily: Font.strong, fontSize: 14, color: Colors.cream, marginTop: 6, lineHeight: 18 },
  dropRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10 },
  dropCover: { width: 44, height: 44, backgroundColor: Colors.cardBg },
  dropText: { fontFamily: Font.body, fontSize: 16, color: Colors.cream, lineHeight: 22 },
  dropLabel: { fontFamily: Font.strong, color: Colors.rust },
  dropMeta: { fontFamily: Font.body, fontSize: 13, color: Colors.mutedText, marginTop: 3, lineHeight: 18 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 6, borderWidth: 1, borderColor: Colors.border, paddingHorizontal: 10, paddingVertical: 6 },
  chipText: { fontFamily: Font.body, fontSize: 14, color: Colors.cream },
  chipCount: { fontFamily: Font.label, fontSize: 11, color: Colors.olive },
  takesTitle: { fontFamily: Font.display, fontSize: 24, color: Colors.cream },
  takesSub: { fontFamily: Font.body, fontSize: 13, color: Colors.mutedText, marginTop: 2 },
  take: { marginTop: 18 },
  takeBy: { fontFamily: Font.body, fontSize: 15, color: Colors.mutedText, marginTop: 12 },
  dots: { flexDirection: 'row', gap: 6, marginTop: 14 },
  dot: { width: 6, height: 6, borderRadius: 3, backgroundColor: Colors.border },
  dotOn: { backgroundColor: Colors.rust },
  link: { fontFamily: Font.strong, color: Colors.rust },
});
