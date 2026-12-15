import React, { useEffect, useState } from 'react';
import { View, Text, TouchableOpacity, StyleSheet, SafeAreaView, ScrollView, ActivityIndicator } from 'react-native';
import { Colors } from '../theme/colors';
import { Font } from '../theme/typography';
import { track } from '../analytics/track';
import { Invite, UserProfile, getMyInvites } from '../firebase/firestore';
import UsernameScreen from './UsernameScreen';
import StepDots from '../components/StepDots';

// The first-run intro. Two paths:
//   invited  (someone invited your number to a corner): about, handle, profile, discover, then join that corner
//   everyone else (App Store, requested an invite):       about, handle, profile, corners, discover, then Corners home
// 'replay' is the same tour from the profile ("How Corners works"), without the handle.
// Everything it says is in COPY below.

type Step = 'about' | 'handle' | 'profile' | 'corners' | 'discover';

interface Page { kicker: string; title: string; body?: string; points: { name: string; text: string }[] }

const COPY: Record<Exclude<Step, 'handle'>, Page> = {
  about: {
    kicker: 'WELCOME TO CORNERS',
    title: 'Where music finds its people.',
    body: 'Corners are small groups where friends share the music they can\'t stop playing. No algorithm and no feed of strangers: just your people and what they\'re listening to.',
    points: [
      { name: 'Corners', text: 'Share songs, albums and what you think of them with a small group.' },
      { name: 'Your profile', text: 'Your favorite artists, your collection and your Taste Maker.' },
      { name: 'Discover', text: 'The week\'s new releases, and a game that figures out your taste.' },
    ],
  },
  profile: {
    kicker: 'YOUR PROFILE',
    title: 'Show people what you\'re about.',
    body: 'Tap your avatar at the top of the screen to open your profile. It\'s what people see when they tap you.',
    points: [
      { name: 'Favorite artists', text: 'Pin the four artists that say the most about you.' },
      { name: 'Collection', text: 'The albums that really represent you. Add them from any album\'s page.' },
      { name: 'Taste Maker', text: 'Two albums at a time: pick the one you\'d rather own. After 30 picks, Corners tells you what kind of listener you are, and it shows on your profile. It changes as your taste does.' },
    ],
  },
  corners: {
    kicker: 'CORNERS',
    title: 'Find your corner, or start one.',
    body: 'The Corners tab is home. Your invites are at the top, then the latest from every corner you\'re in.',
    points: [
      { name: 'Start one', text: 'Tap + New Corner, name it, choose private or public, and invite people by phone number. A private corner holds up to 20 people.' },
      { name: 'Find one', text: 'Browse Public Corners and ask to join. The owner lets you in.' },
      { name: 'Inside a corner', text: 'Share a link from Spotify, Apple Music, Bandcamp, YouTube or SoundCloud, or an album from the catalog, and talk about it. Replies sit right under what they answer.' },
    ],
  },
  discover: {
    kicker: 'DISCOVER',
    title: 'Something new, every week.',
    body: 'The Discover tab is where you find what to listen to next.',
    points: [
      { name: 'New releases', text: 'Every Friday, the week\'s most anticipated records.' },
      { name: 'Still in rotation', text: 'What people keep coming back to, and the year\'s highest-rated albums.' },
      { name: 'Taste Maker', text: 'Play it here any time. The more you pick, the better it knows you.' },
      { name: 'Search', text: 'The whole Corners catalog, with a page for every album.' },
    ],
  },
};

export interface OnboardingResult { profile?: UserProfile; join?: Invite }

interface Props {
  mode: 'new' | 'replay';
  uid: string;
  phoneNumber: string;
  onDone: (result: OnboardingResult) => void;
}

export default function OnboardingScreen({ mode, uid, phoneNumber, onDone }: Props) {
  // undefined while we look for invites to your number (new accounts only).
  const [invites, setInvites] = useState<Invite[] | undefined>(mode === 'replay' ? [] : undefined);
  const [profile, setProfile] = useState<UserProfile | undefined>(undefined);
  const [index, setIndex] = useState(0);

  useEffect(() => {
    if (mode === 'replay') return;
    let live = true;
    // A slow network shouldn't hold anyone at a spinner: after a few seconds, carry on without.
    const timeout = setTimeout(() => { if (live) setInvites(prev => prev ?? []); }, 5000);
    getMyInvites(phoneNumber, uid).then(found => { if (live) setInvites(prev => prev ?? found); });
    return () => { live = false; clearTimeout(timeout); };
  }, [mode, phoneNumber, uid]);

  // Which path, and its screens (worked out before the early return below, so the analytics hooks
  // always run in the same order).
  const loaded = invites !== undefined;
  const invited = !!invites && invites.length > 0;
  const path = mode === 'replay' ? 'replay' : invited ? 'invited' : 'fresh';
  const steps: Step[] = mode === 'replay'
    ? ['about', 'profile', 'corners', 'discover']
    : invited ? ['about', 'handle', 'profile', 'discover'] : ['about', 'handle', 'profile', 'corners', 'discover'];

  // One intro_started per run, then intro_step each time a screen shows (the handle included).
  useEffect(() => { if (loaded) track('intro_started', { path, count: steps.length }); }, [loaded]);
  useEffect(() => { if (loaded) track('intro_step', { step: steps[index], index, path }); }, [loaded, index]);

  if (!invites) {
    return (
      <View style={[s.container, s.center]}>
        <ActivityIndicator color={Colors.rust} />
      </View>
    );
  }

  const step = steps[index];
  const last = index === steps.length - 1;
  const handleAt = steps.indexOf('handle');
  // Once the account exists there's no going back to the handle, and the rest can be skipped.
  const pastHandle = handleAt === -1 || index > handleAt;
  const finish = (action: string, join?: Invite) => {
    track('intro_done', { path, action });
    onDone({ profile, join });
  };

  if (step === 'handle') {
    return (
      <UsernameScreen
        uid={uid}
        phoneNumber={phoneNumber}
        step={{ index, total: steps.length }}
        onComplete={p => { setProfile(p); setIndex(i => i + 1); }}
      />
    );
  }

  const page = COPY[step];
  const first = invites[0];
  const kicker = step === 'about' && invited
    ? `@${first.invitedByUsername} invited you to ${first.cornerName}`.toUpperCase()
    : page.kicker;

  // The last screen's buttons: join the corner you were invited to (one invite), see them all (several),
  // or go to Corners.
  let primary = { label: 'NEXT', onPress: () => setIndex(i => i + 1) };
  let secondary: { label: string; onPress: () => void } | null =
    pastHandle && index > 0 && steps[index - 1] !== 'handle' ? { label: '← Back', onPress: () => setIndex(i => i - 1) } : null;
  if (last) {
    if (mode === 'replay') primary = { label: 'DONE', onPress: () => finish('done') };
    else if (invites.length === 1) {
      primary = { label: `JOIN ${first.cornerName.toUpperCase()}`, onPress: () => finish('join', first) };
      secondary = { label: 'Not now', onPress: () => finish('not_now') };
    } else if (invited) primary = { label: 'SEE YOUR INVITES', onPress: () => finish('invites') };
    else primary = { label: 'GO TO CORNERS', onPress: () => finish('go') };
  }

  return (
    <SafeAreaView style={s.container}>
      <View style={s.topBar}>
        <StepDots index={index} total={steps.length} />
        {pastHandle && !last ? (
          <TouchableOpacity onPress={() => { track('intro_skipped', { from: step, path }); setIndex(steps.length - 1); }} hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }} accessibilityRole="button">
            <Text style={s.skip}>SKIP</Text>
          </TouchableOpacity>
        ) : mode === 'replay' ? (
          <TouchableOpacity onPress={() => finish('close')} hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }} accessibilityRole="button">
            <Text style={s.skip}>CLOSE</Text>
          </TouchableOpacity>
        ) : null}
      </View>

      <ScrollView contentContainerStyle={s.inner} showsVerticalScrollIndicator={false}>
        <Text style={s.kicker}>{kicker}</Text>
        <Text style={s.title}>{page.title}</Text>
        <View style={s.rule} />
        {page.body ? <Text style={s.body}>{page.body}</Text> : null}
        {page.points.map(p => (
          <View key={p.name} style={s.point}>
            <View style={s.bullet} />
            <View style={{ flex: 1 }}>
              <Text style={s.pointName}>{p.name}</Text>
              <Text style={s.pointText}>{p.text}</Text>
            </View>
          </View>
        ))}
      </ScrollView>

      <View style={s.footer}>
        <TouchableOpacity style={s.btn} onPress={primary.onPress} accessibilityRole="button">
          <Text style={s.btnText} numberOfLines={1}>{primary.label}</Text>
        </TouchableOpacity>
        {secondary ? (
          <TouchableOpacity onPress={secondary.onPress} style={s.secondary} accessibilityRole="button">
            <Text style={s.secondaryText}>{secondary.label}</Text>
          </TouchableOpacity>
        ) : <View style={s.secondary} />}
      </View>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  container: { flex: 1, backgroundColor: Colors.background },
  center: { alignItems: 'center', justifyContent: 'center' },
  topBar: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingHorizontal: 32, paddingTop: 20, paddingBottom: 8, minHeight: 48,
  },
  skip: { fontFamily: Font.label, fontSize: 12, color: Colors.mutedText, letterSpacing: 1 },
  inner: { paddingHorizontal: 32, paddingTop: 24, paddingBottom: 24 },
  kicker: { fontFamily: Font.label, fontSize: 12, color: Colors.amberText, letterSpacing: 1, lineHeight: 18 },
  title: { fontFamily: Font.display, fontSize: 36, lineHeight: 40, color: Colors.cream, marginTop: 10 },
  rule: { width: 80, height: 1, backgroundColor: Colors.rust, marginVertical: 18 },
  body: { fontFamily: Font.body, fontSize: 17, lineHeight: 25, color: Colors.cream, marginBottom: 10 },
  point: { flexDirection: 'row', gap: 14, marginTop: 16 },
  bullet: { width: 8, height: 8, backgroundColor: Colors.rust, marginTop: 7 },
  pointName: { fontFamily: Font.strong, fontSize: 16, color: Colors.cream },
  pointText: { fontFamily: Font.body, fontSize: 16, lineHeight: 23, color: Colors.mutedText, marginTop: 2 },
  footer: { paddingHorizontal: 32, paddingBottom: 12, paddingTop: 8 },
  btn: { backgroundColor: Colors.rust, paddingVertical: 16, paddingHorizontal: 12, alignItems: 'center' },
  btnText: { fontFamily: Font.label, fontSize: 14, color: Colors.onRust, letterSpacing: 1 },
  secondary: { alignItems: 'center', paddingVertical: 14, minHeight: 46 },
  secondaryText: { fontFamily: Font.body, fontSize: 16, color: Colors.mutedText },
});
