import { useEffect, useRef, useState } from 'react';
import { ReleaseComment, Release, subscribeToCommentsByUser, getRelease } from '../firebase/firestore';
import { db } from '../firebase/config';
import { CatalogAlbum, ProfileReview, loadCatalog, subscribeToCatalogReviewsBy } from '../firebase/catalog';

// A person's reviews: comments on weekly releases and reviews of catalog albums (both public),
// plus the releases and albums they were left on, so each review can say what it is about.
export function useReviewsBy(uid: string) {
  const [reviews, setReviews] = useState<ReleaseComment[]>([]);
  const [releases, setReleases] = useState<Record<string, Release>>({});
  const [loading, setLoading] = useState(true);
  const [catalogReviews, setCatalogReviews] = useState<ProfileReview[]>([]);
  const [albums, setAlbums] = useState<Record<string, CatalogAlbum>>({});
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

  // Catalog reviews, and the catalog (cached for the session) to name the albums.
  useEffect(() => {
    setCatalogReviews([]);
    const unsub = subscribeToCatalogReviewsBy(db, uid, setCatalogReviews, () => setCatalogReviews([]));
    return unsub;
  }, [uid]);
  useEffect(() => {
    if (catalogReviews.length === 0) return;
    let live = true;
    loadCatalog(db).then(c => { if (live) setAlbums(Object.fromEntries(c.map(a => [a.id, a]))); }).catch(() => {});
    return () => { live = false; };
  }, [catalogReviews.length]);

  return { reviews, releases, loading, catalogReviews, albums };
}
