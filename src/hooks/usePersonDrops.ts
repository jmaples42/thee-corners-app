import { useEffect, useMemo, useState } from 'react';
import { Corner, Message, Post, isTextMessage, subscribeToUserCorners, subscribeToCornerMessages } from '../firebase/firestore';
import { useMe } from './useMe';

const MAX_DROPS = 20;

// What a person has dropped, limited to corners you are both in. Drops live under corners that
// only members can read, so this is also the visibility rule: no shared corner, nothing to show.
// For your own uid it is every corner you are in. `mentions` is the other side: messages and drops
// by other people that tag this person (@handle), from the same corners.
export function usePersonDrops(personUid: string) {
  const me = useMe();
  const myUid = me?.uid;
  const [myCorners, setMyCorners] = useState<Corner[] | undefined>(undefined);
  const [postsByCorner, setPostsByCorner] = useState<Record<string, Message[]>>({});

  useEffect(() => {
    if (!myUid) return;
    return subscribeToUserCorners(myUid, setMyCorners);
  }, [myUid]);

  const shared = useMemo(
    () => myCorners?.filter(c => c.memberUids.includes(personUid)),
    [myCorners, personUid],
  );
  const sharedKey = shared?.map(c => c.id).join(',') ?? '';

  useEffect(() => {
    setPostsByCorner({});
    if (!shared || shared.length === 0) return;
    const unsubs = shared.map(c =>
      subscribeToCornerMessages(c.id, messages => {
        // Keep only what this person made or was tagged in (drops by them, anything that tags them).
        const relevant = messages.filter(m => (m.uid === personUid && !isTextMessage(m)) || (m.uid !== personUid && !!m.mentions?.includes(personUid)));
        setPostsByCorner(prev => ({ ...prev, [c.id]: relevant }));
      }),
    );
    return () => unsubs.forEach(u => u());
  }, [sharedKey, personUid]);

  const { drops, mentions } = useMemo(() => {
    if (!shared) return { drops: undefined, mentions: undefined };
    // Wait until every shared corner has answered so the list doesn't jump around.
    if (shared.some(c => postsByCorner[c.id] === undefined)) return { drops: undefined, mentions: undefined };
    const all = shared.flatMap(c => postsByCorner[c.id]).sort((a, b) => b.createdAt - a.createdAt);
    return {
      drops: all.filter((m): m is Post => m.uid === personUid).slice(0, MAX_DROPS),
      mentions: all.filter(m => m.uid !== personUid).slice(0, MAX_DROPS),
    };
  }, [shared, postsByCorner, personUid]);

  return { shared, drops, mentions };
}
