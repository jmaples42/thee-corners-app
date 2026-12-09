import { Firestore, collection, getDocs } from 'firebase/firestore';

// One album in Corners' own catalog (catalog/{id}, built by scripts/catalog). Readable by any
// signed-in person; only the admin key writes it.
export interface CatalogAlbum {
  id: string;
  rank: number;
  title: string;
  artist: string;
  year: number;
  cover?: string;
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
