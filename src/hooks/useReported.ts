import { useEffect, useState } from 'react';
import { db } from '../firebase/config';
import { watchReported } from '../firebase/reports';

// The keys (see reportKey) of everything this person has reported, live. Empty until it loads.
const NONE = new Set<string>();
export function useReported(uid: string): Set<string> {
  const [keys, setKeys] = useState<Set<string>>(NONE);
  useEffect(() => (uid ? watchReported(db, uid, setKeys) : undefined), [uid]);
  return keys;
}
