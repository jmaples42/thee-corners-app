import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  Firestore, arrayRemove, arrayUnion, collection, collectionGroup, deleteDoc, doc, getDoc, getDocs, onSnapshot, orderBy, query, setDoc, updateDoc, where,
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
  // Genres, most important first (from the bulk import; older albums have none).
  genres?: string[];
  // The release date as known: "2015-03-15", "2015-03" or "2015".
  releaseDate?: string;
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

// The catalog is searched on the phone (instant results, no search service), so the phone needs all of
// it. It is published twice: one doc per album (album pages, reviews) and as a few big documents
// (catalogBundle, see scripts/catalog/bundle.js). The app reads the bundle's small meta doc, keeps its
// saved copy while the version matches, and downloads the chunks only when the catalog has changed:
// a few reads a launch instead of one per album. Until a bundle is published (or if it can't be read)
// it falls back to reading every album doc. Either way it is fetched once per session; a failed
// fetch isn't remembered.
let cached: Promise<CatalogAlbum[]> | null = null;

const META_KEY = 'catalog:meta';
const chunkKey = (i: number) => `catalog:c${i}`;

const tidy = (albums: (CatalogAlbum & { hidden?: boolean })[]): CatalogAlbum[] => {
  const byId = new Map<string, CatalogAlbum>();
  for (const a of albums) if (!a.hidden && a.title && a.artist) byId.set(a.id, a);   // a repeat can only come from a publish in progress
  return [...byId.values()].sort((a, b) => a.rank - b.rank);
};

async function loadBundle(db: Firestore): Promise<CatalogAlbum[]> {
  const metaSnap = await getDoc(doc(db, 'catalogBundle', 'meta'));
  if (!metaSnap.exists()) throw new Error('no catalog bundle yet');
  const meta = metaSnap.data() as { version: string; chunks: number };
  try {
    const saved = await AsyncStorage.getItem(META_KEY);
    if (saved && JSON.parse(saved).version === meta.version) {
      const parts = await AsyncStorage.multiGet(Array.from({ length: meta.chunks }, (_, i) => chunkKey(i)));
      if (parts.every(([, v]) => !!v)) return parts.flatMap(([, v]) => JSON.parse(v as string) as CatalogAlbum[]);
    }
  } catch {
    // A damaged saved copy is just downloaded again.
  }
  const snaps = await Promise.all(Array.from({ length: meta.chunks }, (_, i) => getDoc(doc(db, 'catalogBundle', `c${i}`))));
  const jsons = snaps.map(sn => {
    const j = sn.data()?.json;
    if (typeof j !== 'string') throw new Error('catalog bundle is incomplete');
    return j;
  });
  const albums = jsons.flatMap(j => JSON.parse(j) as CatalogAlbum[]);
  // Chunks first, the version last: a half-saved copy is never mistaken for a whole one.
  AsyncStorage.multiSet(jsons.map((j, i) => [chunkKey(i), j] as [string, string]))
    .then(() => AsyncStorage.setItem(META_KEY, JSON.stringify({ version: meta.version })))
    .catch(() => {});
  return albums;
}

export function loadCatalog(db: Firestore): Promise<CatalogAlbum[]> {
  if (!cached) {
    cached = loadBundle(db)
      .catch(() => getDocs(collection(db, 'catalog')).then(snap => snap.docs.map(d => ({ id: d.id, ...d.data() } as CatalogAlbum & { hidden?: boolean }))))
      .then(tidy)
      .catch(e => { cached = null; throw e; });
  }
  return cached;
}
