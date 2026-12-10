import { useEffect, useState } from 'react';
import { db } from '../firebase/config';
import { watchBlocked } from '../firebase/blocks';

// The uids of the people this person has blocked, live. Empty until it loads.
const NONE = new Set<string>();
export function useBlocked(uid: string): Set<string> {
  const [uids, setUids] = useState<Set<string>>(NONE);
  useEffect(() => (uid ? watchBlocked(db, uid, setUids) : undefined), [uid]);
  return uids;
}
