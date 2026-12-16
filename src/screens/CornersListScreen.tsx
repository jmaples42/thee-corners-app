import React, { useEffect, useMemo, useState } from 'react';
import {
  View, Text, FlatList, TouchableOpacity, StyleSheet, SafeAreaView, Alert, ActivityIndicator, Image,
} from 'react-native';
import { Colors } from '../theme/colors';
import { Font } from '../theme/typography';
import { track } from '../analytics/track';
import AppHeader from '../components/AppHeader';
import TrendingSection from '../components/TrendingSection';
import type { AlbumSeed } from './CatalogAlbumScreen';
import {
  Corner, Invite, Message, isTextMessage, subscribeToUserCorners, subscribeToPublicCorners, subscribeToMyInvites,
  subscribeToLatestMessages, acceptInvite, declineInvite,
} from '../firebase/firestore';
import { reportKey } from '../firebase/reports';
import { useReported } from '../hooks/useReported';
import { useBlocked } from '../hooks/useBlocked';
import { postedAt } from '../utils/time';

function timeAgo(ts: number) {
  const d = Date.now() - ts;
  if (d < 3600000) return `${Math.floor(d / 60000)}m ago`;
  if (d < 86400000) return `${Math.floor(d / 3600000)}h ago`;
  if (d < 7 * 86400000) return `${Math.floor(d / 86400000)}d ago`;
  return `${Math.floor(d / (7 * 86400000))}w ago`;
}

// What a message shows in the "Latest" list: a label for what's attached, the words, and a cover.
function preview(m: Message): { label?: string; text: string; cover?: string } {
  if (isTextMessage(m)) {
    if (m.album) return { label: 'Album', text: m.text || `${m.album.artist} - ${m.album.title}`, cover: m.album.cover };
    return { text: m.text };
  }
  const meta = m.linkMeta;
  return {
    label: meta?.source === 'corners' ? 'Album' : 'Link',
    text: m.text?.trim() || meta?.title || m.link,
    cover: meta?.thumbnail,
  };
}

interface Props {
  currentUid: string;
  currentPhone: string;
  onOpenCorner: (corner: Corner) => void;
  onCreateCorner: () => void;
  onOpenAlbum: (album: AlbumSeed) => void;
}

export default function CornersListScreen({
  currentUid, currentPhone, onOpenCorner, onCreateCorner, onOpenAlbum,
}: Props) {
  const [corners, setCorners] = useState<Corner[]>([]);
  const [invites, setInvites] = useState<Invite[]>([]);
  const [busyInvite, setBusyInvite] = useState<string | null>(null);
  const [headerH, setHeaderH] = useState(48);
  // 'mine' = corners you're in; 'public' = every public corner anyone can read and ask to join.
  const [seg, setSeg] = useState<'mine' | 'public'>('mine');
  const [publicCorners, setPublicCorners] = useState<Corner[] | null>(null);
  const [publicError, setPublicError] = useState(false);

  useEffect(() => subscribeToMyInvites(currentPhone, currentUid, setInvites), [currentPhone, currentUid]);

  // The newest few messages of each corner you're in, keyed by corner id.
  const [latestByCorner, setLatestByCorner] = useState<Record<string, Message[]>>({});
  const reported = useReported(currentUid);
  const blocked = useBlocked(currentUid);
  const cornerIds = corners.map(c => c.id).sort().join(',');
  useEffect(() => {
    const ids = cornerIds ? cornerIds.split(',') : [];
    const unsubs = ids.map(id =>
      subscribeToLatestMessages(id, 10, ms => setLatestByCorner(prev => ({ ...prev, [id]: ms })))
    );
    return () => unsubs.forEach(u => u());
  }, [cornerIds]);
  // One row per corner: its newest message you can see, newest first. Corners with nothing yet are left out.
  const latest = useMemo(() => corners
    .map(corner => {
      const message = (latestByCorner[corner.id] ?? []).find(m =>
        m.uid === currentUid || (!blocked.has(m.uid) && !reported.has(reportKey('post', corner.id, m.id))));
      return message ? { corner, message } : null;
    })
    .filter((x): x is { corner: Corner; message: Message } => !!x)
    .sort((a, b) => b.message.createdAt - a.message.createdAt),
  [corners, latestByCorner, blocked, reported, currentUid]);

  const handleAccept = async (invite: Invite) => {
    setBusyInvite(invite.id);
    try {
      await acceptInvite(invite, currentUid);
      track('corner_joined', { via: 'invite' });
    } catch (e) {
      console.error(e);
      Alert.alert(
        "Couldn't join",
        'This corner may be full, or the invite was withdrawn.'
      );
    } finally {
      setBusyInvite(null);
    }
  };

  const handleDecline = async (invite: Invite) => {
    setBusyInvite(invite.id);
    try {
      await declineInvite(invite);
    } catch (e) {
      console.error(e);
    } finally {
      setBusyInvite(null);
    }
  };

  useEffect(() => {
    const unsub = subscribeToUserCorners(currentUid, setCorners);
    return unsub;
  }, [currentUid]);

  useEffect(() => {
    if (seg !== 'public') return;
    setPublicError(false);
    return subscribeToPublicCorners(setPublicCorners, () => { setPublicError(true); setPublicCorners([]); });
  }, [seg]);

  const mineIds = new Set(corners.map(c => c.id));

  return (
    <SafeAreaView style={s.container}>
      <View style={{ flex: 1 }}>
      <FlatList
        data={seg === 'mine' ? corners : (publicCorners ?? [])}
        ListHeaderComponent={
          <View style={{ paddingTop: headerH }}>
          {invites.length > 0 && (
            <View style={s.section}>
              <Text style={s.sectionLabel}>MY INVITES</Text>
              {invites.map(inv => (
                <View key={inv.id} style={s.inviteCard}>
                  <Text style={s.inviteCorner}>{inv.cornerName}</Text>
                  <Text style={s.inviteBy}>invited by @{inv.invitedByUsername}</Text>
                  {busyInvite === inv.id ? (
                    <ActivityIndicator color={Colors.rust} style={{ marginTop: 12 }} />
                  ) : (
                    <View style={s.inviteActions}>
                      <TouchableOpacity style={s.acceptBtn} onPress={() => handleAccept(inv)}>
                        <Text style={s.acceptBtnText}>ACCEPT</Text>
                      </TouchableOpacity>
                      <TouchableOpacity style={s.declineBtn} onPress={() => handleDecline(inv)}>
                        <Text style={s.declineBtnText}>DECLINE</Text>
                      </TouchableOpacity>
                    </View>
                  )}
                </View>
              ))}
            </View>
          )}
          {latest.length > 0 && (
            <View style={s.section}>
              <Text style={s.sectionLabel}>LATEST FROM MY CORNERS</Text>
              {latest.map(({ corner, message }) => {
                const p = preview(message);
                return (
                  <TouchableOpacity
                    key={corner.id}
                    style={s.latestRow}
                    onPress={() => onOpenCorner(corner)}
                    activeOpacity={0.75}
                    accessibilityRole="button"
                  >
                    {p.cover ? <Image source={{ uri: p.cover }} style={s.latestCover} /> : null}
                    <View style={{ flex: 1 }}>
                      <Text style={s.latestText} numberOfLines={2}>
                        {p.label ? <Text style={s.latestLabel}>{p.label}: </Text> : null}
                        {p.text}
                      </Text>
                      <Text style={s.latestMeta} numberOfLines={2}>
                        In <Text style={s.latestCorner}>{corner.name}</Text> @{message.username} posted {postedAt(message.createdAt)}
                      </Text>
                    </View>
                  </TouchableOpacity>
                );
              })}
            </View>
          )}
          <TrendingSection currentUid={currentUid} myCorners={corners} onOpenCorner={onOpenCorner} onOpenAlbum={onOpenAlbum} />
          <View style={s.segRow}>
            {(['mine', 'public'] as const).map(k => (
              <TouchableOpacity key={k} style={[s.segBtn, seg === k && s.segBtnOn]} onPress={() => setSeg(k)} accessibilityRole="button" accessibilityState={{ selected: seg === k }}>
                <Text style={[s.segText, seg === k && s.segTextOn]}>{k === 'mine' ? 'MY CORNERS' : 'PUBLIC CORNERS'}</Text>
              </TouchableOpacity>
            ))}
          </View>
          </View>
        }
        keyExtractor={c => c.id}
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingBottom: 60 }}
        renderItem={({ item }) => (
          <TouchableOpacity
            style={s.cornerCard}
            onPress={() => onOpenCorner(item)}
            activeOpacity={0.75}
          >
            <View style={s.cornerLeft}>
              <Text style={s.cornerName}>{item.name}</Text>
              <Text style={s.cornerMeta}>
                {item.memberUids.length} {item.memberUids.length === 1 ? 'member' : 'members'}
                {item.ownerUid === currentUid ? '  ·  yours' : ''}
                {item.isPublic ? '  ·  public' : ''}
                {seg === 'public' && mineIds.has(item.id) && item.ownerUid !== currentUid ? '  ·  joined' : ''}
              </Text>
            </View>
            <Text style={s.lastActive}>{timeAgo(item.lastActivityAt)}</Text>
          </TouchableOpacity>
        )}
        ListEmptyComponent={
          seg === 'public' ? (
            publicCorners === null ? (
              <ActivityIndicator color={Colors.rust} style={{ marginTop: 48 }} />
            ) : (
              <View style={s.empty}>
                <Text style={s.emptyTitle}>{publicError ? "Couldn't load them." : 'No public corners yet.'}</Text>
                <Text style={s.emptyBody}>
                  {publicError ? 'Check your connection and try again.' : 'Make one of yours public, and it shows up here for everyone.'}
                </Text>
              </View>
            )
          ) : (
          <View style={s.empty}>
            <Text style={s.emptyTitle}>No corners yet.</Text>
            <Text style={s.emptyBody}>Create one and invite your people.</Text>
            <TouchableOpacity style={s.emptyBtn} onPress={onCreateCorner}>
              <Text style={s.emptyBtnText}>CREATE A CORNER</Text>
            </TouchableOpacity>
          </View>
          )
        }
      />
      <AppHeader
        onHeight={setHeaderH}
        right={
          <TouchableOpacity style={s.newBtn} onPress={onCreateCorner} accessibilityRole="button" accessibilityLabel="New corner">
            <Text style={s.newBtnText}>+ NEW CORNER</Text>
          </TouchableOpacity>
        }
      />
      </View>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  container: { flex: 1, backgroundColor: Colors.background },
  segRow: { flexDirection: 'row', gap: 8, paddingHorizontal: 20, paddingTop: 16, paddingBottom: 10 },
  segBtn: { borderWidth: 1, borderColor: Colors.border, paddingHorizontal: 12, paddingVertical: 8 },
  segBtnOn: { borderColor: Colors.rust },
  segText: { fontFamily: Font.label, fontSize: 12, color: Colors.mutedText, letterSpacing: 1 },
  segTextOn: { color: Colors.rust },
  sectionLabel: {
    fontFamily: Font.label, fontSize: 12, color: Colors.amberText,
    letterSpacing: 1,
  },
  // No box: the profile square beside it carries the frame, and two boxes made the bar lopsided.
  newBtn: { paddingHorizontal: 8, paddingVertical: 7 },
  newBtnText: { fontFamily: Font.label, fontSize: 12, color: Colors.rust, letterSpacing: 1 },
  cornerCard: {
    flexDirection: 'row', alignItems: 'center',
    paddingHorizontal: 20, paddingVertical: 20,
    borderBottomWidth: 1, borderBottomColor: Colors.border,
  },
  cornerLeft: { flex: 1 },
  cornerName: { fontFamily: Font.display, fontSize: 18, color: Colors.cream, marginBottom: 4 },
  cornerMeta: { fontFamily: Font.label, fontSize: 12, color: Colors.mutedText, letterSpacing: 1 },
  lastActive: { fontFamily: Font.label, fontSize: 12, color: Colors.olive },
  section: {
    paddingHorizontal: 20, paddingTop: 18, paddingBottom: 14,
    borderBottomWidth: 1, borderBottomColor: Colors.border,
  },
  inviteCard: {
    borderWidth: 1, borderColor: Colors.rust, backgroundColor: Colors.cardBg,
    padding: 14, marginTop: 10,
  },
  inviteCorner: { fontFamily: Font.display, fontSize: 18, color: Colors.cream },
  inviteBy: { fontFamily: Font.body, fontSize: 15, color: Colors.mutedText, marginTop: 2 },
  latestRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10 },
  latestCover: { width: 44, height: 44, backgroundColor: Colors.cardBg },
  latestText: { fontFamily: Font.body, fontSize: 16, color: Colors.cream, lineHeight: 22 },
  latestLabel: { fontFamily: Font.strong, color: Colors.rust },
  latestMeta: { fontFamily: Font.body, fontSize: 13, color: Colors.mutedText, marginTop: 3, lineHeight: 18 },
  latestCorner: { fontFamily: Font.strong, color: Colors.cream },
  inviteActions: { flexDirection: 'row', gap: 8, marginTop: 12 },
  acceptBtn: { backgroundColor: Colors.rust, paddingHorizontal: 18, paddingVertical: 10 },
  acceptBtnText: { fontFamily: Font.label, fontSize: 12, color: Colors.onRust, letterSpacing: 1 },
  declineBtn: { borderWidth: 1, borderColor: Colors.border, paddingHorizontal: 18, paddingVertical: 10 },
  declineBtnText: { fontFamily: Font.label, fontSize: 12, color: Colors.mutedText, letterSpacing: 1 },
  empty: { padding: 48, alignItems: 'center' },
  emptyTitle: { fontFamily: Font.display, fontSize: 22, color: Colors.cream, marginBottom: 8 },
  emptyBody: {
    fontFamily: Font.body, fontSize: 16, color: Colors.mutedText,
    marginBottom: 28, textAlign: 'center', lineHeight: 25,
  },
  emptyBtn: { borderWidth: 1, borderColor: Colors.rust, paddingHorizontal: 24, paddingVertical: 12 },
  emptyBtnText: { fontFamily: Font.label, fontSize: 12, color: Colors.rust, letterSpacing: 1 },
});
