import React, { useEffect, useRef, useState } from 'react';
import { View, Text, TouchableOpacity, StyleSheet, ActivityIndicator, Animated, Linking, Alert } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { onAuthStateChanged, signOut } from 'firebase/auth';
import { Colors } from '../theme/colors';
import { Font } from '../theme/typography';
import { track } from '../analytics/track';
import { auth } from '../firebase/config';
import AuthScreen from '../screens/AuthScreen';
import OnboardingScreen, { OnboardingResult } from '../screens/OnboardingScreen';
import CornersListScreen from '../screens/CornersListScreen';
import CornerDetailScreen from '../screens/CornerDetailScreen';
import CreateCornerScreen from '../screens/CreateCornerScreen';
import CornerManageScreen from '../screens/CornerManageScreen';
import CornerRecommendScreen from '../screens/CornerRecommendScreen';
import { useLiveCorner } from '../hooks/useLiveCorner';
import ComposerScreen from '../screens/ComposerScreen';
import CornerPickerSheet from '../components/CornerPickerSheet';
import BrowseScreen from '../screens/BrowseScreen';
import ReleaseDetailScreen from '../screens/ReleaseDetailScreen';
import CatalogAlbumScreen, { AlbumSeed } from '../screens/CatalogAlbumScreen';
import MethodologyScreen from '../screens/MethodologyScreen';
import MySavesScreen, { SaveFilter } from '../screens/MySavesScreen';
import SearchScreen from '../screens/SearchScreen';
import ProfileScreen from '../screens/ProfileScreen';
import PersonScreen from '../screens/PersonScreen';
import TasteGameScreen from '../screens/TasteGameScreen';
import FinishProfileSheet from '../components/FinishProfileSheet';
import { shouldOfferFinishProfile } from '../utils/profileNudge';
import { Corner, Release, UserProfile, getLegacyUser, acceptInvite, getCorner } from '../firebase/firestore';
import { db } from '../firebase/config';
import { ensureProfile } from '../firebase/profiles';
import { primeProfile } from '../hooks/useProfile';
import { MeContext } from '../hooks/useMe';
import { isInviteLink } from '../utils/invite';

type Tab = 'connect' | 'discover';
// 'intro' is the first-run intro (OnboardingScreen), which includes choosing a handle.
type Stage = 'loading' | 'auth' | 'intro' | 'app';
type CornersView = 'list' | 'detail' | 'create' | 'compose' | 'manage' | 'recommend';
type BrowseView = 'list' | 'detail' | 'methodology' | 'saved' | 'search' | 'taste';

const TABS: { key: Tab; label: string; icon: keyof typeof Ionicons.glyphMap; iconActive: keyof typeof Ionicons.glyphMap }[] = [
  { key: 'connect', label: 'Corners', icon: 'chatbubbles-outline', iconActive: 'chatbubbles' },
  { key: 'discover', label: 'Discover', icon: 'compass-outline', iconActive: 'compass' },
];

function TabBar({ active, onPress }: { active: Tab; onPress: (t: Tab) => void }) {
  const [barWidth, setBarWidth] = useState(0);
  const activeIndex = TABS.findIndex(t => t.key === active);
  const anim = useRef(new Animated.Value(activeIndex)).current;

  useEffect(() => {
    Animated.spring(anim, {
      toValue: activeIndex,
      useNativeDriver: true,
      friction: 9,
      tension: 90,
    }).start();
  }, [activeIndex]);

  const slotWidth = barWidth / TABS.length;
  const pillWidth = Math.min(slotWidth - 8, 88);
  const translateX = anim.interpolate({
    inputRange: TABS.map((_, i) => i),
    outputRange: TABS.map((_, i) => i * slotWidth + (slotWidth - pillWidth) / 2),
  });

  return (
    <View style={tb.wrap}>
      <View style={tb.bar} onLayout={e => setBarWidth(e.nativeEvent.layout.width)}>
        {barWidth > 0 && (
          <Animated.View
            style={[tb.pill, { width: pillWidth, transform: [{ translateX }] }]}
          />
        )}
        {TABS.map(t => {
          const isActive = t.key === active;
          return (
            <TouchableOpacity key={t.key} style={tb.tab} onPress={() => onPress(t.key)} activeOpacity={0.7}>
              <Ionicons
                name={isActive ? t.iconActive : t.icon}
                size={20}
                color={isActive ? Colors.cream : Colors.mutedText}
              />
              <Text style={[tb.label, isActive && tb.labelActive]} maxFontSizeMultiplier={1.3}>{t.label}</Text>
            </TouchableOpacity>
          );
        })}
      </View>
    </View>
  );
}

const tb = StyleSheet.create({
  wrap: { paddingHorizontal: 16, paddingBottom: 28, backgroundColor: Colors.background },
  bar: {
    flexDirection: 'row',
    backgroundColor: Colors.cardBg,
    borderRadius: 28,
    borderWidth: 1,
    borderColor: Colors.border,
    paddingVertical: 10,
    shadowColor: Colors.cream,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.08,
    shadowRadius: 12,
    elevation: 4,
  },
  pill: {
    position: 'absolute',
    top: 6, bottom: 6, left: 0,
    backgroundColor: Colors.darkBrown,
    borderRadius: 22,
  },
  tab: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 3, paddingVertical: 2 },
  label: {
    fontFamily: Font.label, fontSize: 12,
    color: Colors.mutedText, letterSpacing: 0.5,
  },
  labelActive: { color: Colors.cream },
});

export default function AppNavigator() {
  const [stage, setStage] = useState<Stage>('loading');
  const [uid, setUid] = useState('');
  const [pendingPhone, setPendingPhone] = useState('');
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [activeTab, setActiveTab] = useState<Tab>('connect');
  const [cornersView, setCornersView] = useState<CornersView>('list');
  const [openedCorner, setSelectedCorner] = useState<Corner | null>(null);
  // The open corner, kept live so new members and visibility changes show up as they happen.
  const selectedCorner = useLiveCorner(openedCorner);
  const [browseView, setBrowseView] = useState<BrowseView>('list');
  const [selectedRelease, setSelectedRelease] = useState<Release | null>(null);
  const [releaseBackTo, setReleaseBackTo] = useState<BrowseView>('list');
  const [browseWeek, setBrowseWeek] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [profileOpen, setProfileOpen] = useState(false);
  // The intro again, opened from the profile ("How Corners works").
  const [introAgain, setIntroAgain] = useState(false);
  // Taste. Maker. was opened from the profile (so it opens on your taste and goes back there).
  const [tasteFromProfile, setTasteFromProfile] = useState(false);
  // My Saves: which kind it opens on, and whether back returns to the profile it was opened from.
  const [savedFilter, setSavedFilter] = useState<SaveFilter>('release');
  const [savedFromProfile, setSavedFromProfile] = useState(false);
  const [viewing, setViewing] = useState<{ uid: string; fallbackName?: string } | null>(null);
  const [finishSheet, setFinishSheet] = useState(false);
  // An album page open on top of whatever you were looking at (a profile, a search); back returns there.
  const [album, setAlbum] = useState<AlbumSeed | null>(null);
  // Dropping an album from its page: the album waiting for a corner to be chosen, then the one the
  // composer opens with.
  const [pickCornerFor, setPickCornerFor] = useState<AlbumSeed | null>(null);
  const [dropAlbum, setDropAlbum] = useState<AlbumSeed | null>(null);

  // An invitation link (universal link or custom scheme) sends you to Connect, where the
  // INVITATIONS card is. A cold start already lands there; this covers the app being open.
  useEffect(() => {
    const sub = Linking.addEventListener('url', ({ url }) => {
      if (isInviteLink(url)) {
        setActiveTab('connect');
        setCornersView('list');
      }
    });
    return () => sub.remove();
  }, []);

  // One app_open per launch once someone is in the app (new or returning), for retention.
  const opened = useRef(false);
  useEffect(() => {
    if (stage === 'app' && !opened.current) { opened.current = true; track('app_open'); }
  }, [stage]);

  // ── Restore a persisted phone-auth session on launch ───────────────────────

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (user) => {
      if (!user) {
        // Signed out (or never signed in): drop everything the last person had open.
        setProfile(null);
        setProfileOpen(false);
        setFinishSheet(false);
        setViewing(null);
        setActiveTab('connect');
        setCornersView('list');
        setBrowseView('list');
        setSelectedCorner(null);
        setAlbum(null);
        setPickCornerFor(null);
        setDropAlbum(null);
        setStage('auth');
        return;
      }
      setUid(user.uid);
      let existing: UserProfile | null = null;
      try {
        // Accounts from before profiles existed are carried over here; if that fails for any
        // reason the legacy record still gets the person into the app.
        const legacy = await getLegacyUser(user.uid);
        existing = await ensureProfile(db, user.uid, user.phoneNumber ?? '', legacy);
        if (!existing && legacy) existing = { uid: user.uid, phoneNumber: user.phoneNumber ?? '', ...legacy };
      } catch (e) {
        console.warn('profile load failed', e);
      }
      if (existing) {
        primeProfile(existing);
        setProfile(existing);
        setStage('app');
      } else {
        setPendingPhone(user.phoneNumber ?? '');
        setStage('intro');
      }
    });
    return unsub;
  }, []);

  // ── Auth / onboarding stages ────────────────────────────────────────────────

  if (stage === 'loading') {
    return (
      <View style={{ flex: 1, backgroundColor: Colors.background, alignItems: 'center', justifyContent: 'center' }}>
        <ActivityIndicator color={Colors.amber} />
      </View>
    );
  }

  if (stage === 'auth') {
    return (
      <AuthScreen
        onAuthenticated={(newUid, phoneNumber) => {
          setUid(newUid);
          setPendingPhone(phoneNumber);
          setStage('intro');
        }}
      />
    );
  }

  if (stage === 'intro') {
    // Ends on the Corners tab; if they chose to join the corner they were invited to, inside it.
    const finishIntro = async ({ profile: newProfile, join }: OnboardingResult) => {
      if (!newProfile) return;
      primeProfile(newProfile);
      setProfile(newProfile);
      setActiveTab('connect');
      setCornersView('list');
      setStage('app');
      if (!join) return;
      try {
        await acceptInvite(join, newProfile.uid);
        track('invite_joined');
        track('corner_joined', { via: 'intro' });
        const corner = await getCorner(join.cornerId);
        if (corner) {
          setSelectedCorner(corner);
          setCornersView('detail');
        }
      } catch {
        track('invite_join_failed');
        Alert.alert(
          "Couldn't join",
          'This corner may be full, or the invite was withdrawn.'
        );
      }
    };
    return <OnboardingScreen mode="new" uid={uid} phoneNumber={pendingPhone} onDone={finishIntro} />;
  }

  if (!profile) {
    // Shouldn't happen — app stage requires a saved profile — but keep the
    // type checker honest and avoid rendering the tabs with no identity.
    return (
      <View style={{ flex: 1, backgroundColor: Colors.background, alignItems: 'center', justifyContent: 'center' }}>
        <ActivityIndicator color={Colors.amber} />
      </View>
    );
  }

  // ── Corners stack (modal-style full screens, no tab bar) ──────────────────

  if (album) {
    return (
      <>
        <CatalogAlbumScreen
          album={album}
          uid={uid}
          username={profile.username}
          onBack={() => setAlbum(null)}
          onDrop={setPickCornerFor}
        />
        <CornerPickerSheet
          visible={!!pickCornerFor}
          uid={uid}
          onDismiss={() => setPickCornerFor(null)}
          onPick={corner => {
            setDropAlbum(pickCornerFor);
            setPickCornerFor(null);
            setAlbum(null);
            // The album may have been opened from a profile; the composer sits behind those.
            setProfileOpen(false);
            setViewing(null);
            setSelectedCorner(corner);
            setActiveTab('connect');
            setCornersView('compose');
          }}
        />
      </>
    );
  }

  if (introAgain && profile) {
    return <OnboardingScreen mode="replay" uid={profile.uid} phoneNumber="" onDone={() => setIntroAgain(false)} />;
  }

  if (viewing && !profileOpen) {
    return (
      <PersonScreen
        uid={viewing.uid}
        fallbackName={viewing.fallbackName}
        onBack={() => setViewing(null)}
        onOpenAlbum={setAlbum}
        onOpenRelease={release => {
          setViewing(null);
          setSelectedRelease(release);
          setReleaseBackTo('list');
          setActiveTab('discover');
          setBrowseView('detail');
        }}
      />
    );
  }

  if (profileOpen && profile) {
    return (
      <ProfileScreen
        profile={profile}
        onBack={() => setProfileOpen(false)}
        onOpenIntro={() => setIntroAgain(true)}
        onSaved={setProfile}
        onSignOut={() => { signOut(auth).catch(e => console.warn('sign out failed', e)); }}
        onOpenAlbum={setAlbum}
        onOpenCorner={corner => {
          setProfileOpen(false);
          setSelectedCorner(corner);
          setActiveTab('connect');
          setCornersView('detail');
        }}
        onOpenSaves={() => {
          setProfileOpen(false);
          setSavedFilter('all');
          setSavedFromProfile(true);
          setActiveTab('discover');
          setBrowseView('saved');
        }}
        onOpenRelease={release => {
          // From the profile's saves: back goes to My Saves, then the profile.
          setProfileOpen(false);
          setSavedFilter('all');
          setSavedFromProfile(true);
          setSelectedRelease(release);
          setReleaseBackTo('saved');
          setActiveTab('discover');
          setBrowseView('detail');
        }}
        onOpenTaste={() => {
          // Opens on the page about your taste; back returns here.
          setProfileOpen(false);
          setTasteFromProfile(true);
          setActiveTab('discover');
          setBrowseView('taste');
        }}
      />
    );
  }

  if (cornersView === 'create') {
    return (
      <CreateCornerScreen
        currentUid={uid}
        currentPhone={profile.phoneNumber}
        username={profile.username}
        onCreated={(cornerId, cornerName, isPublic) => {
          setSelectedCorner({
            id: cornerId,
            name: cornerName,
            ownerUid: uid,
            memberUids: [uid],
            createdAt: Date.now(),
            isPublic,
            lastActivityAt: Date.now(),
          });
          setCornersView('detail');
        }}
        onCancel={() => setCornersView('list')}
      />
    );
  }

  if (cornersView === 'compose' && selectedCorner) {
    return (
      <ComposerScreen
        currentUid={uid}
        username={profile.username}
        cornerId={selectedCorner.id}
        cornerName={selectedCorner.name}
        memberUids={selectedCorner.memberUids}
        initialAlbum={dropAlbum}
        onPosted={() => {
          setDropAlbum(null);
          setCornersView('detail');
          shouldOfferFinishProfile(profile).then(offer => { if (offer) setFinishSheet(true); });
        }}
        onCancel={() => { setDropAlbum(null); setCornersView('detail'); }}
      />
    );
  }

  if (cornersView === 'manage' && selectedCorner && selectedCorner.ownerUid === uid) {
    return (
      <CornerManageScreen
        corner={selectedCorner}
        currentUid={uid}
        currentPhone={profile.phoneNumber}
        username={profile.username}
        onBack={() => setCornersView('detail')}
      />
    );
  }

  // A member (not the owner) of a private corner suggests someone to the owner.
  if (cornersView === 'recommend' && selectedCorner && !selectedCorner.isPublic
      && selectedCorner.ownerUid !== uid && selectedCorner.memberUids.includes(uid)) {
    return (
      <CornerRecommendScreen
        corner={selectedCorner}
        currentUid={uid}
        currentPhone={profile.phoneNumber}
        username={profile.username}
        onBack={() => setCornersView('detail')}
      />
    );
  }

  // ── Main app (tabbed) ─────────────────────────────────────────────────────

  const renderConnectTab = () => {
    if (cornersView === 'detail' && selectedCorner) {
      return (
        <CornerDetailScreen
          corner={selectedCorner}
          currentUid={uid}
          username={profile.username}
          onBack={() => setCornersView('list')}
          onCompose={() => setCornersView('compose')}
          onManage={selectedCorner.ownerUid === uid ? () => setCornersView('manage') : undefined}
          onRecommend={
            !selectedCorner.isPublic && selectedCorner.ownerUid !== uid && selectedCorner.memberUids.includes(uid)
              ? () => setCornersView('recommend')
              : undefined
          }
        />
      );
    }
    return (
      <CornersListScreen
        currentUid={uid}
        currentPhone={profile.phoneNumber}
        onOpenCorner={(corner) => {
          setSelectedCorner(corner);
          setCornersView('detail');
        }}
        onCreateCorner={() => setCornersView('create')}
        onOpenAlbum={setAlbum}
      />
    );
  };

  const handleTabPress = (tab: Tab) => {
    setActiveTab(tab);
    if (tab === 'connect' && cornersView !== 'list' && cornersView !== 'detail') {
      setCornersView('list');
    }
    if (tab === 'discover' && browseView !== 'list') {
      setBrowseView('list');
    }
  };

  const renderDiscoverTab = () => {
    if (browseView === 'detail' && selectedRelease) {
      return (
        <ReleaseDetailScreen
          release={selectedRelease}
          currentUid={uid}
          username={profile.username}
          onBack={() => setBrowseView(releaseBackTo)}
        />
      );
    }
    if (browseView === 'search') {
      return (
        <SearchScreen
          query={searchQuery}
          onChangeQuery={setSearchQuery}
          onOpenAlbum={setAlbum}
          onOpenRelease={(release) => {
            setSelectedRelease(release);
            setReleaseBackTo('search');
            setBrowseView('detail');
          }}
          onBack={() => setBrowseView('list')}
        />
      );
    }
    if (browseView === 'saved') {
      return (
        <MySavesScreen
          key={savedFilter}
          currentUid={uid}
          initialFilter={savedFilter}
          onOpenRelease={(release) => {
            setSelectedRelease(release);
            setReleaseBackTo('saved');
            setBrowseView('detail');
          }}
          onOpenCorner={corner => {
            setSavedFromProfile(false);
            setBrowseView('list');
            setSelectedCorner(corner);
            setActiveTab('connect');
            setCornersView('detail');
          }}
          onBack={() => {
            setBrowseView('list');
            if (savedFromProfile) { setSavedFromProfile(false); setProfileOpen(true); }
          }}
        />
      );
    }
    if (browseView === 'methodology') {
      return <MethodologyScreen onBack={() => setBrowseView('list')} />;
    }
    if (browseView === 'taste') {
      return (
        <TasteGameScreen
          uid={uid}
          startOn={tasteFromProfile ? 'taste' : 'play'}
          onBack={() => {
            setBrowseView('list');
            if (tasteFromProfile) { setTasteFromProfile(false); setProfileOpen(true); }
          }}
          onOpenAlbum={setAlbum}
        />
      );
    }
    return (
      <BrowseScreen
        onOpenRelease={(release) => {
          setSelectedRelease(release);
          setReleaseBackTo('list');
          setBrowseView('detail');
        }}
        onOpenMethodology={() => setBrowseView('methodology')}
        onOpenSaved={() => { setSavedFilter('release'); setSavedFromProfile(false); setBrowseView('saved'); }}
        onOpenSearch={() => setBrowseView('search')}
        onOpenTaste={() => { setTasteFromProfile(false); setBrowseView('taste'); }}
        week={browseWeek}
        onChangeWeek={setBrowseWeek}
      />
    );
  };

  const renderTab = () => {
    switch (activeTab) {
      case 'connect': return renderConnectTab();
      case 'discover': return renderDiscoverTab();
    }
  };

  return (
    <MeContext.Provider value={{
      uid,
      openProfile: () => setProfileOpen(true),
      openPerson: (otherUid, fallbackName) => (otherUid === uid ? setProfileOpen(true) : setViewing({ uid: otherUid, fallbackName })),
      openAlbum: setAlbum,
    }}>
      <View style={{ flex: 1, backgroundColor: Colors.background }}>
        <View style={{ flex: 1 }}>
          {renderTab()}
        </View>
        <TabBar active={activeTab} onPress={handleTabPress} />
        <FinishProfileSheet
          visible={finishSheet}
          profile={profile}
          onFinish={() => { setFinishSheet(false); setProfileOpen(true); }}
          onDismiss={() => setFinishSheet(false)}
        />
      </View>
    </MeContext.Provider>
  );
}
