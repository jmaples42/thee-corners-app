import {
  Firestore, arrayRemove, arrayUnion, collection, collectionGroup, deleteDoc, doc, getDocs, onSnapshot, orderBy, query, setDoc, updateDoc, where,
} from 'firebase/firestore';

// One album in Corners' own catalog (catalog/{id}, built by scripts/catalog). Readable by any
// signed-in person; only the admin key writes it.
export interface CatalogAlbum {
  id: string;
  rank: number;
  title: string;
  artist: string;
  year: number;
  cover?: string;
  label?: string;
  // Best-of lists the album was imported from, e.g. { name: 'Pitchfork: 50 Best Albums of 2026', year: 2026, rank: 4 }.
  lists?: { name: string; year: number; rank?: number | null }[];
}

// A person's review of a catalog album: catalog/{albumId}/reviews/{uid}, so one per person per
// album (writing again edits it). The doc id is the reviewer's uid.
export const REVIEW_MAX = 1000;

export interface CatalogReview {
  id: string;
  uid: string;
  username: string;
  text: string;
  createdAt: number;
  editedAt?: number;
  // emoji -> uids of the people who chose it
  reactions?: Record<string, string[]>;
}

// A review plus the album it is about (the id of the catalog doc it sits under).
export type ProfileReview = CatalogReview & { albumId: string };

// Everything one person has reviewed, newest first (a collection-group query over every album's
// reviews; needs the reviews index and the recursive read rule).
export function subscribeToCatalogReviewsBy(
  db: Firestore,
  uid: string,
  onReviews: (reviews: ProfileReview[]) => void,
  onError?: () => void,
): () => void {
  const q = query(collectionGroup(db, 'reviews'), where('uid', '==', uid), orderBy('createdAt', 'desc'));
  return onSnapshot(
    q,
    snap => onReviews(snap.docs.map(d => ({ id: d.id, albumId: d.ref.parent.parent?.id ?? '', ...d.data() } as ProfileReview)).filter(r => r.albumId)),
    () => onError?.(),
  );
}

export const cleanReview = (text: string) => text.trim().slice(0, REVIEW_MAX);

export async function createCatalogReview(db: Firestore, albumId: string, uid: string, username: string, text: string): Promise<void> {
  await setDoc(doc(db, 'catalog', albumId, 'reviews', uid), { uid, username, text: cleanReview(text), createdAt: Date.now() });
}

export async function updateCatalogReview(db: Firestore, albumId: string, uid: string, text: string): Promise<void> {
  await updateDoc(doc(db, 'catalog', albumId, 'reviews', uid), { text: cleanReview(text), editedAt: Date.now() });
}

// Add or take back your own reaction on someone's review (the rules allow only your own uid).
export async function toggleCatalogReviewReaction(
  db: Firestore, albumId: string, reviewId: string, emoji: string, uid: string, hasReacted: boolean,
): Promise<void> {
  await updateDoc(doc(db, 'catalog', albumId, 'reviews', reviewId), {
    [`reactions.${emoji}`]: hasReacted ? arrayRemove(uid) : arrayUnion(uid),
  });
}

export async function deleteCatalogReview(db: Firestore, albumId: string, uid: string): Promise<void> {
  await deleteDoc(doc(db, 'catalog', albumId, 'reviews', uid));
}

export function subscribeToCatalogReviews(
  db: Firestore,
  albumId: string,
  onReviews: (reviews: CatalogReview[]) => void,
  onError?: () => void,
): () => void {
  const q = query(collection(db, 'catalog', albumId, 'reviews'), orderBy('createdAt', 'desc'));
  return onSnapshot(
    q,
    snap => onReviews(snap.docs.map(d => ({ id: d.id, ...d.data() } as CatalogReview))),
    () => onError?.(),
  );
}

// The whole catalog is a few hundred small docs, so it is fetched once per session and searched on
// the phone: instant results, no search service. A failed fetch isn't remembered.
let cached: Promise<CatalogAlbum[]> | null = null;

export function loadCatalog(db: Firestore): Promise<CatalogAlbum[]> {
  if (!cached) {
    cached = getDocs(collection(db, 'catalog'))
      .then(snap => snap.docs
        .map(d => ({ id: d.id, ...d.data() } as CatalogAlbum & { hidden?: boolean }))
        .filter(a => !a.hidden && a.title && a.artist)
        .sort((a, b) => a.rank - b.rank))
      .catch(e => { cached = null; throw e; });
  }
  return cached;
}
