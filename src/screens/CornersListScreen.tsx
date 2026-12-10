import React, { useEffect, useState } from 'react';
import {
  View, Text, FlatList, TouchableOpacity, StyleSheet, SafeAreaView, Alert, ActivityIndicator,
} from 'react-native';
import { Colors } from '../theme/colors';
import { Font } from '../theme/typography';
import AppHeader from '../components/AppHeader';
import {
  Corner, Invite, subscribeToUserCorners, subscribeToPublicCorners, subscribeToMyInvites, acceptInvite, declineInvite,
} from '../firebase/firestore';

function timeAgo(ts: number) {
  const d = Date.now() - ts;
  if (d < 3600000) return `${Math.floor(d / 60000)}m ago`;
  if (d < 86400000) return `${Math.floor(d / 3600000)}h ago`;
  if (d < 7 * 86400000) return `${Math.floor(d / 86400000)}d ago`;
  return `${Math.floor(d / (7 * 86400000))}w ago`;
}

interface Props {
  currentUid: string;
  currentPhone: string;
  onOpenCorner: (corner: Corner) => void;
  onCreateCorner: () => void;
}

export default function CornersListScreen({
  currentUid, currentPhone, onOpenCorner, onCreateCorner,
}: Props) {
  const [corners, setCorners] = useState<Corner[]>([]);
  const [invites, setInvites] = useState<Invite[]>([]);
  const [busyInvite, setBusyInvite] = useState<string | null>(null);
  const [headerH, setHeaderH] = useState(48);
  // 'mine' = corners you're in; 'public' = every public corner anyone can read and ask to join.
  const [seg, setSeg] = useState<'mine' | 'public'>('mine');
  const [publicCorners, setPublicCorners] = useState<Corner[] | null>(null);
  const [publicError, setPublicError] = useState(false);

  useEffect(() => {
    if (!currentPhone) return;
    return subscribeToMyInvites(currentPhone, setInvites);
  }, [currentPhone]);

  const handleAccept = async (invite: Invite) => {
    setBusyInvite(invite.id);
    try {
      await acceptInvite(invite, currentUid);
    } catch (e) {
      console.error(e);
      Alert.alert(
        "Couldn't join",
        'This corner may be full (free corners hold 5 people) or the invite was withdrawn.'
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
          {seg === 'mine' && invites.length > 0 && (
            <View style={s.invitesSection}>
              <Text style={s.sectionLabel}>INVITATIONS</Text>
              {invites.map(inv => (
                <View key={inv.id} style={s.inviteCard}>
                  <Text style={s.inviteText}>
                    <Text style={s.inviteBold}>{inv.invitedByUsername}</Text> invited you to{' '}
                    <Text style={s.inviteBold}>{inv.cornerName}</Text>
                  </Text>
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
  invitesSection: {
    paddingHorizontal: 20, paddingTop: 18, paddingBottom: 8,
    borderBottomWidth: 1, borderBottomColor: Colors.border,
  },
  inviteCard: {
    borderWidth: 1, borderColor: Colors.rust, backgroundColor: Colors.cardBg,
    padding: 14, marginTop: 10,
  },
  inviteText: { fontFamily: Font.body, fontSize: 16, color: Colors.cream, lineHeight: 23 },
  inviteBold: { fontFamily: Font.strong },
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
