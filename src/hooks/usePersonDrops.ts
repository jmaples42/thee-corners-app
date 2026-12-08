import { useEffect, useMemo, useState } from 'react';
import { Corner, Post, subscribeToUserCorners, subscribeToCornerPosts } from '../firebase/firestore';
import { useMe } from './useMe';

const MAX_DROPS = 20;

// What a person has dropped, limited to corners you are both in. Drops live under corners that
// only members can read, so this is also the visibility rule: no shared corner, nothing to show.
// For your own uid it is every corner you are in.
export function usePersonDrops(personUid: string) {
  const me = useMe();
  const myUid = me?.uid;
  const [myCorners, setMyCorners] = useState<Corner[] | undefined>(undefined);
  const [postsByCorner, setPostsByCorner] = useState<Record<string, Post[]>>({});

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
      subscribeToCornerPosts(c.id, posts => {
        const theirs = posts.filter(p => p.uid === personUid);
        setPostsByCorner(prev => ({ ...prev, [c.id]: theirs }));
      }),
    );
    return () => unsubs.forEach(u => u());
  }, [sharedKey, personUid]);

  const drops = useMemo(() => {
    if (!shared) return undefined;
    // Wait until every shared corner has answered so the list doesn't jump around.
    if (shared.some(c => postsByCorner[c.id] === undefined)) return undefined;
    return shared
      .flatMap(c => postsByCorner[c.id])
      .sort((a, b) => b.createdAt - a.createdAt)
      .slice(0, MAX_DROPS);
  }, [shared, postsByCorner]);

  return { shared, drops };
}
