import { Firestore, collection, deleteDoc, doc, getDocs, onSnapshot, orderBy, query, setDoc, updateDoc } from 'firebase/firestore';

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
}

export const cleanReview = (text: string) => text.trim().slice(0, REVIEW_MAX);

export async function createCatalogReview(db: Firestore, albumId: string, uid: string, username: string, text: string): Promise<void> {
  await setDoc(doc(db, 'catalog', albumId, 'reviews', uid), { uid, username, text: cleanReview(text), createdAt: Date.now() });
}

export async function updateCatalogReview(db: Firestore, albumId: string, uid: string, text: string): Promise<void> {
  await updateDoc(doc(db, 'catalog', albumId, 'reviews', uid), { text: cleanReview(text), editedAt: Date.now() });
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
