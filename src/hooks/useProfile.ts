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
