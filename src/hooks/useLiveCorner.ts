import { useEffect, useState } from 'react';
import { Corner, subscribeToCorner } from '../firebase/firestore';

// The corner you have open, kept up to date: new members, the owner flipping it public. Until the
// first update (or if it can no longer be read) you get the copy you opened it with.
export function useLiveCorner(corner: Corner | null): Corner | null {
  const [live, setLive] = useState<Corner | null>(null);
  const id = corner?.id;
  useEffect(() => {
    setLive(null);
    if (!id) return;
    return subscribeToCorner(id, setLive);
  }, [id]);
  return live && live.id === id ? live : corner;
}
