import { Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import Constants from 'expo-constants';
import { addDoc, collection, serverTimestamp } from 'firebase/firestore';
import { auth, db } from '../firebase/config';

// Product analytics: small events written to Firestore's events/ collection, which phones can add to
// but never read (see firestore.rules). The dashboard (npm run analytics) reads them with the service
// account. No phone numbers, names or message text: only what happened, on which install and account.
//
// Every event name and prop key must also be listed in firestore.rules (eventName / eventProps), or
// the write is refused. Development builds send nothing.

export type EventName =
  // Sign-in (before an account exists: the install id ties these to what follows)
  | 'auth_viewed' | 'auth_code_sent' | 'auth_code_failed' | 'auth_verified' | 'auth_verify_failed'
  // The first-run intro
  | 'intro_started' | 'intro_step' | 'handle_chosen' | 'intro_skipped' | 'intro_done'
  | 'invite_joined' | 'invite_join_failed'
  // What people do afterwards
  | 'app_open' | 'post_created' | 'taste_picks' | 'persona_reached' | 'corner_created' | 'corner_joined'
  // The Trending section on the Corners tab (kind: album, drop)
  | 'trend_tapped'
  | 'item_saved';

export interface EventProps {
  step?: string; index?: number; path?: string; action?: string; from?: string; reason?: string;
  kind?: string; typed?: boolean; persona?: string; public?: boolean; via?: string; count?: number;
}

const INSTALL_KEY = 'corners.installId';
let installId: Promise<string> | null = null;

// A random id for this install, kept on the phone; it links what someone did before signing in
// to what they did after.
function getInstallId(): Promise<string> {
  if (!installId) {
    installId = AsyncStorage.getItem(INSTALL_KEY).then(async existing => {
      if (existing) return existing;
      const id = Array.from({ length: 4 }, () => Math.random().toString(36).slice(2, 10)).join('').slice(0, 24);
      await AsyncStorage.setItem(INSTALL_KEY, id).catch(() => {});
      return id;
    }).catch(() => 'unknown');
  }
  return installId;
}

const VERSION = String(Constants.expoConfig?.version ?? 'unknown').slice(0, 40);

// Fire and forget: analytics never slows the app down or shows an error.
export function track(name: EventName, props: EventProps = {}): void {
  if (__DEV__) return;
  const clean: Record<string, string | number | boolean> = {};
  (Object.keys(props) as (keyof EventProps)[]).forEach(k => {
    const v = props[k];
    if (v === undefined || v === null) return;
    clean[k] = typeof v === 'string' ? v.slice(0, 60) : v;
  });
  getInstallId()
    .then(id => addDoc(collection(db, 'events'), {
      name,
      props: clean,
      installId: id,
      uid: auth.currentUser?.uid ?? null,
      at: Date.now(),
      serverAt: serverTimestamp(),
      platform: Platform.OS === 'ios' || Platform.OS === 'android' ? Platform.OS : 'web',
      version: VERSION,
    }))
    .catch(() => {});
}
