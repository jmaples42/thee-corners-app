import {
  Firestore, doc, collection, query, orderBy, onSnapshot, getDoc, setDoc, updateDoc, deleteDoc, writeBatch, deleteField,
} from 'firebase/firestore';
import type { PublicProfile, UserProfile, Avatar, FavoriteArtist, CollectionAlbum } from './firestore';

// Public profile = what other people see (profiles/{uid}); the phone number stays in users/{uid},
// which only the owner will be able to read once the old open rule is tightened. Every function
// takes the Firestore instance so the rules tests can run them against the emulator.
export const USERNAME_RE = /^[a-z0-9_]{3,20}$/;

export const normalizeUsername = (s: string) => s.trim().toLowerCase();

export async function isUsernameAvailable(db: Firestore, username: string): Promise<boolean> {
  const snap = await getDoc(doc(db, 'usernames', normalizeUsername(username)));
  return !snap.exists();
}

// Who owns this handle? Null if nobody does (or it isn't a handle).
export async function findByHandle(db: Firestore, handle: string): Promise<{ uid: string; username: string } | null> {
  const username = normalizeUsername(handle.replace(/^@/, ''));
  if (!USERNAME_RE.test(username)) return null;
  const snap = await getDoc(doc(db, 'usernames', username));
  return snap.exists() ? { uid: snap.data().uid as string, username } : null;
}

export async function getProfile(db: Firestore, uid: string): Promise<PublicProfile | null> {
  const snap = await getDoc(doc(db, 'profiles', uid));
  return snap.exists() ? (snap.data() as PublicProfile) : null;
}

// One batch reserves the handle and writes both records, so a handle can never be claimed twice
// (a second claim fails the usernames create rule and rolls the whole batch back).
export async function createAccount(
  db: Firestore,
  a: { uid: string; phoneNumber: string; username: string; genres: string[] },
): Promise<UserProfile> {
  const username = normalizeUsername(a.username);
  const now = Date.now();
  const profile: PublicProfile = { uid: a.uid, username, genres: a.genres, createdAt: now };
  const batch = writeBatch(db);
  batch.set(doc(db, 'usernames', username), { uid: a.uid });
  batch.set(doc(db, 'profiles', a.uid), profile);
  // The old shape is kept for builds that still read it; it goes away when users/ is locked down.
  batch.set(doc(db, 'users', a.uid), { uid: a.uid, phoneNumber: a.phoneNumber, username, genres: a.genres, createdAt: now });
  await batch.commit();
  return { ...profile, phoneNumber: a.phoneNumber };
}

// Accounts made before profiles existed only have users/{uid}. On sign-in their own device copies
// the public part across. Two old accounts could share a handle (it was only checked client-side),
// so a taken handle gets a numeric suffix.
export async function ensureProfile(
  db: Firestore,
  uid: string,
  phoneNumber: string,
  legacy: { username: string; genres: string[]; createdAt: number } | null,
): Promise<UserProfile | null> {
  const existing = await getProfile(db, uid);
  if (existing) return { ...existing, phoneNumber };
  if (!legacy) return null;

  const base = normalizeUsername(legacy.username).replace(/[^a-z0-9_]/g, '').slice(0, 17) || 'user';
  const candidates = [base, ...Array.from({ length: 9 }, (_, i) => `${base}${i + 2}`)];
  for (const username of candidates) {
    if (!USERNAME_RE.test(username)) continue;
    const profile: PublicProfile = { uid, username, genres: legacy.genres ?? [], createdAt: legacy.createdAt ?? Date.now() };
    try {
      const batch = writeBatch(db);
      batch.set(doc(db, 'usernames', username), { uid });
      batch.set(doc(db, 'profiles', uid), profile);
      await batch.commit();
      return { ...profile, phoneNumber };
    } catch {
      // handle taken (or a transient failure): try the next candidate
    }
  }
  return null;
}

// Moves your handle in one batch: reserve the new one (fails if taken), release the old one, update
// the profile and the old users record. The rules refuse any partial version of this.
export async function changeUsername(db: Firestore, uid: string, oldUsername: string, newUsername: string): Promise<string> {
  const next = normalizeUsername(newUsername);
  const old = normalizeUsername(oldUsername);
  if (!USERNAME_RE.test(next)) throw new Error('invalid-username');
  if (next === old) return next;
  const batch = writeBatch(db);
  batch.set(doc(db, 'usernames', next), { uid });
  batch.delete(doc(db, 'usernames', old));
  batch.update(doc(db, 'profiles', uid), { username: next, updatedAt: Date.now() });
  batch.set(doc(db, 'users', uid), { username: next }, { merge: true });
  await batch.commit();
  return next;
}

export type ProfilePatch = Partial<Pick<PublicProfile, 'displayName' | 'bio' | 'genres' | 'avatar' | 'favoriteArtists'>>;

export async function updateProfile(db: Firestore, uid: string, patch: ProfilePatch): Promise<void> {
  // Firestore rejects undefined, so only send what was given.
  const clean: Record<string, unknown> = { updatedAt: Date.now() };
  (Object.keys(patch) as (keyof ProfilePatch)[]).forEach(k => {
    if (patch[k] !== undefined) clean[k] = patch[k];
  });
  await updateDoc(doc(db, 'profiles', uid), clean);
}

// Your Taste. Maker. persona on your public profile (null takes it off, e.g. after starting over).
export async function setPersona(db: Firestore, uid: string, personaId: string | null): Promise<void> {
  await updateDoc(doc(db, 'profiles', uid), { persona: personaId ?? deleteField(), updatedAt: Date.now() });
}

// ── Favorite artists: the four pinned at the top of a profile ───────────────────────────────────
export const FAVORITES_MAX = 4;

// Firestore rejects undefined fields, so an artist without a photo simply has no image key.
export function cleanArtists(list: FavoriteArtist[]): FavoriteArtist[] {
  return list.slice(0, FAVORITES_MAX).map(a => ({ id: a.id, name: a.name, ...(a.image ? { image: a.image } : {}) }));
}

export async function setFavoriteArtists(db: Firestore, uid: string, artists: FavoriteArtist[]): Promise<FavoriteArtist[]> {
  const clean = cleanArtists(artists);
  await updateProfile(db, uid, { favoriteArtists: clean });
  return clean;
}

// ── Collection: any number of albums, one doc each, keyed by the catalogue id ──────────────────
// A subcollection (not an array on the profile) because it has no limit, and keying by album id
// means adding the same album twice is the same write.
export async function addToCollection(
  db: Firestore,
  uid: string,
  album: { id: string; title: string; artist: string; cover?: string },
): Promise<void> {
  await setDoc(doc(db, 'profiles', uid, 'collection', album.id), {
    title: album.title,
    artist: album.artist,
    ...(album.cover ? { cover: album.cover } : {}),
    addedAt: Date.now(),
  });
}

export async function removeFromCollection(db: Firestore, uid: string, albumId: string): Promise<void> {
  await deleteDoc(doc(db, 'profiles', uid, 'collection', albumId));
}

// Newest first. Readable by any signed-in person, like the rest of a profile.
export function subscribeToCollection(
  db: Firestore,
  uid: string,
  onAlbums: (albums: CollectionAlbum[]) => void,
  onError?: () => void,
): () => void {
  const q = query(collection(db, 'profiles', uid, 'collection'), orderBy('addedAt', 'desc'));
  return onSnapshot(
    q,
    snap => onAlbums(snap.docs.map(d => ({ id: d.id, ...d.data() } as CollectionAlbum))),
    () => onError?.(),
  );
}

export type { Avatar };
