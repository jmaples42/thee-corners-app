import { useEffect, useRef, useState } from 'react';
import { ReleaseComment, Release, subscribeToCommentsByUser, getRelease } from '../firebase/firestore';

// A person's reviews (release comments, which are public) plus the releases they were left on,
// so each review can say what it is about.
export function useReviewsBy(uid: string) {
  const [reviews, setReviews] = useState<ReleaseComment[]>([]);
  const [releases, setReleases] = useState<Record<string, Release>>({});
  const [loading, setLoading] = useState(true);
  const known = useRef(new Set<string>());

  useEffect(() => {
    known.current = new Set();
    setReleases({});
    setReviews([]);
    setLoading(true);
    const unsub = subscribeToCommentsByUser(uid, comments => {
      setReviews(comments);
      setLoading(false);
      const unseen = [...new Set(comments.map(c => c.releaseId))].filter(id => !known.current.has(id));
      if (unseen.length === 0) return;
      unseen.forEach(id => known.current.add(id));
      Promise.all(unseen.map(id => getRelease(id))).then(fetched => {
        setReleases(prev => {
          const next = { ...prev };
          fetched.forEach(r => { if (r) next[r.id] = r; });
          return next;
        });
      });
    });
    return unsub;
  }, [uid]);

  return { reviews, releases, loading };
}
