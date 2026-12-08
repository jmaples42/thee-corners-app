import { useEffect, useState } from 'react';
import { db } from '../firebase/config';
import { getProfile } from '../firebase/profiles';
import type { PublicProfile } from '../firebase/firestore';

// One fetch per person per session, shared by every post, message and card that shows them.
// undefined = still loading; null = no profile (an account that hasn't been migrated yet).
const cache = new Map<string, PublicProfile | null>();
const inflight = new Map<string, Promise<PublicProfile | null>>();

export function primeProfile(p: PublicProfile) {
  cache.set(p.uid, p);
}

export function useProfile(uid: string): PublicProfile | null | undefined {
  const [profile, setProfile] = useState<PublicProfile | null | undefined>(cache.get(uid));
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
