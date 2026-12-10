import { useEffect, useState } from 'react';
import { db } from '../firebase/config';
import { getProfile } from '../firebase/profiles';
import type { PublicProfile } from '../firebase/firestore';

// One fetch per person per session, shared by every post, message and card that shows them.
// undefined = still loading; null = no profile (an account that hasn't been migrated yet).
const cache = new Map<string, PublicProfile | null>();
const inflight = new Map<string, Promise<PublicProfile | null>>();

const listeners = new Set<(p: PublicProfile) => void>();

// Also how an edit reaches every post, header and card that is already showing this person.
export function primeProfile(p: PublicProfile) {
  cache.set(p.uid, p);
  listeners.forEach(l => l(p));
}

export function useProfile(uid: string): PublicProfile | null | undefined {
  const [profile, setProfile] = useState<PublicProfile | null | undefined>(cache.get(uid));
  useEffect(() => {
    const onPrimed = (p: PublicProfile) => { if (p.uid === uid) setProfile(p); };
    listeners.add(onPrimed);
    return () => { listeners.delete(onPrimed); };
  }, [uid]);

  useEffect(() => {
    if (cache.has(uid)) {
      setProfile(cache.get(uid));
      return;
    }
    let live = true;
    let p = inflight.get(uid);
    if (!p) {
      p = getProfile(db, uid).catch(() => null);
      inflight.set(uid, p);
    }
    p.then(r => {
      inflight.delete(uid);
      // A failed or empty lookup isn't cached forever: a later render may find it.
      if (r) cache.set(uid, r);
      if (live) setProfile(r);
    });
    return () => { live = false; };
  }, [uid]);
  return profile;
}

// Several people at once (a corner's members, the people a message tags): same cache and updates as
// useProfile, for a list whose length isn't fixed. Missing profiles are simply left out.
export function useProfiles(uids: string[]): PublicProfile[] {
  const key = uids.join(',');
  const [, bump] = useState(0);
  useEffect(() => {
    const onPrimed = (p: PublicProfile) => { if (uids.includes(p.uid)) bump(n => n + 1); };
    listeners.add(onPrimed);
    let live = true;
    uids.filter(u => !cache.has(u)).forEach(u => {
      let p = inflight.get(u);
      if (!p) { p = getProfile(db, u).catch(() => null); inflight.set(u, p); }
      p.then(r => {
        inflight.delete(u);
        if (r) cache.set(u, r);
        if (live) bump(n => n + 1);
      });
    });
    return () => { live = false; listeners.delete(onPrimed); };
  }, [key]);
  return uids.map(u => cache.get(u)).filter((p): p is PublicProfile => !!p);
}
