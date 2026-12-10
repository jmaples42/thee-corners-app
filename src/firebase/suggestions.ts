import { Firestore, collection, doc, getDocs, setDoc } from 'firebase/firestore';
import { albumKey } from '../utils/catalogSearch';

// An album someone asks Corners to add to its catalog. Lives at profiles/{uid}/suggestions/{key},
// private to them; the catalog editor (admin key) gathers everyone's, counts repeats and decides.

// One doc id per album: the same record under another store's naming ("(Deluxe)", a leading "The")
// gets the same key. Albums whose title and artist have no Latin letters or digits fall back to
// the search result's own id so they don't all collapse into one.
export function suggestionKey(title: string, artist: string, fallbackId?: string): string {
  const key = albumKey(title, artist).replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 100);
  if (key.length >= 3) return key;
  return `id_${String(fallbackId ?? 'x').replace(/[^A-Za-z0-9]/g, '').toLowerCase()}`.slice(0, 100);
}

export interface SuggestionInput { id: string; title: string; artist: string; cover?: string }

export async function suggestAlbum(db: Firestore, uid: string, a: SuggestionInput): Promise<string> {
  const key = suggestionKey(a.title, a.artist, a.id);
  await setDoc(doc(db, 'profiles', uid, 'suggestions', key), {
    title: a.title.slice(0, 200),
    artist: a.artist.slice(0, 200),
    ...(a.cover && a.cover.length <= 400 ? { cover: a.cover } : {}),
    createdAt: Date.now(),
  });
  return key;
}

// The keys of everything this person has already suggested.
export async function loadMySuggestions(db: Firestore, uid: string): Promise<Set<string>> {
  const snap = await getDocs(collection(db, 'profiles', uid, 'suggestions'));
  return new Set(snap.docs.map(d => d.id));
}
