import { Firestore, collection, getDocs, onSnapshot, orderBy, query } from 'firebase/firestore';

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

// A person's review of a catalog album (catalog/{id}/reviews/{reviewId}). Same shape as a release
// comment. Nothing writes these yet, so every album's reviews are empty for now.
export interface CatalogReview {
  id: string;
  uid: string;
  username: string;
  text: string;
  createdAt: number;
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
