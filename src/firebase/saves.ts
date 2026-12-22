import {
  collection, deleteDoc, doc, getDocs, limit, onSnapshot, orderBy, query, setDoc, where, writeBatch,
} from 'firebase/firestore';
import { getFunctions, httpsCallable } from 'firebase/functions';
import { app, db, COLLECTIONS } from './config';
import { getRelease } from './firestore';
import type { Post, Release, TextMessage } from './firestore';

// My Saves: drops, takes and weekly releases a person kept (profiles/{uid}/saves, private to them).
// Saved drops and releases also show on their profile through publicSaves, which the server builds
// from the originals (a private Corner's drop without a name); takes never do. See functions/saves.js.

export type SaveKind = 'drop' | 'release' | 'take';

export interface Save {
  id: string;
  kind: SaveKind;
  savedAt: number;
  // When the original was posted (a release: its release date).
  postedAt: number;
  // Who it came from: their handle when it was saved, or "New Releases".
  from: string;
  fromUid?: string;
  cornerId?: string;
  postId?: string;
  releaseId?: string;
  title?: string;
  artist?: string;
  link?: string;
  cover?: string;
  albumId?: string;
  // A take's words.
  text?: string;
}

// What other people see on a profile. A drop from a private Corner has private: true and no name or date.
export interface PublicSave {
  id: string;
  kind: 'drop' | 'release';
  savedAt: number;
  postedAt?: number;
  from?: string;
  fromUid?: string;
  private?: boolean;
  releaseId?: string;
  title: string;
  artist?: string;
  link?: string;
  cover?: string;
  albumId?: string;
}

// "Someone saved your drop": one per post, counting the different people who saved it.
export interface SaveNotice {
  id: string;
  kind: 'saved';
  what: 'drop' | 'take';
  cornerId: string;
  postId: string;
  label: string;
  count: number;
  updatedAt: number;
  seen: boolean;
}

export const RELEASES_SOURCE = 'New Releases';

export const postSaveId = (cornerId: string, postId: string) => `p_${cornerId}_${postId}`;
export const releaseSaveId = (releaseId: string) => `r_${releaseId}`;

const savesOf = (uid: string) => collection(db, COLLECTIONS.PROFILES, uid, 'saves');

// The drop as its card shows it: the title (already "Artist - Title" for most links), with the artist kept
// apart when the drop is an album from Corners' catalog.
export function dropDisplay(post: Post, shownTitle?: string): { title: string; artist?: string } {
  const meta = post.linkMeta;
  const title = (shownTitle || meta.title || post.link || 'A drop').slice(0, 300);
  return meta.source === 'corners' && meta.channel ? { title, artist: meta.channel.slice(0, 200) } : { title };
}

export function saveDrop(uid: string, post: Post, cornerId: string, authorName: string, shownTitle?: string) {
  const meta = post.linkMeta;
  const { title, artist } = dropDisplay(post, shownTitle);
  return setDoc(doc(savesOf(uid), postSaveId(cornerId, post.id)), {
    kind: 'drop',
    savedAt: Date.now(),
    postedAt: post.createdAt,
    from: (authorName || post.username || 'someone').slice(0, 40),
    fromUid: post.uid,
    cornerId,
    postId: post.id,
    title,
    ...(artist ? { artist } : {}),
    link: post.link ?? '',
    ...(meta.thumbnail ? { cover: meta.thumbnail.slice(0, 1000) } : {}),
    ...(meta.source === 'corners' && meta.albumId ? { albumId: meta.albumId } : {}),
  });
}

export function saveTake(uid: string, message: TextMessage, cornerId: string, authorName: string) {
  const album = message.album;
  return setDoc(doc(savesOf(uid), postSaveId(cornerId, message.id)), {
    kind: 'take',
    savedAt: Date.now(),
    postedAt: message.createdAt,
    from: (authorName || message.username || 'someone').slice(0, 40),
    fromUid: message.uid,
    cornerId,
    postId: message.id,
    text: message.text,
    ...(album ? {
      albumId: album.id, title: album.title.slice(0, 300), artist: album.artist.slice(0, 200),
      ...(album.cover ? { cover: album.cover.slice(0, 1000) } : {}),
    } : {}),
  });
}

export function saveRelease(uid: string, release: Release, savedAt = Date.now()) {
  return setDoc(doc(savesOf(uid), releaseSaveId(release.id)), {
    kind: 'release',
    savedAt,
    postedAt: typeof release.releaseDate === 'number' ? release.releaseDate : savedAt,
    from: RELEASES_SOURCE,
    releaseId: release.id,
    title: release.title.slice(0, 300),
    artist: (release.artist ?? '').slice(0, 200),
    ...(release.coverArtUrl ? { cover: release.coverArtUrl.slice(0, 1000) } : {}),
  });
}

export const unsave = (uid: string, saveId: string) => deleteDoc(doc(savesOf(uid), saveId));

// Releases saved before My Saves lived in savedReleases/{uid}_{releaseId}: move them over (keeping when
// they were saved), then remove the old records. Quiet and safe to repeat.
async function moveOldReleaseSaves(uid: string) {
  const old = await getDocs(query(collection(db, COLLECTIONS.SAVED_RELEASES), where('uid', '==', uid)));
  if (old.empty) return;
  for (const d of old.docs) {
    const { releaseId, savedAt } = d.data() as { releaseId: string; savedAt: number };
    const release = releaseId ? await getRelease(releaseId) : null;
    if (release) await saveRelease(uid, release, typeof savedAt === 'number' ? savedAt : Date.now()).catch(() => {});
    await deleteDoc(d.ref).catch(() => {});
  }
}

// One live listener per person, shared by every bookmark on screen, closed with the last of them.
type Store = { saves: Save[]; loaded: boolean; subs: Set<(s: Save[], loaded: boolean) => void>; stop: () => void };
const stores = new Map<string, Store>();
const moved = new Set<string>();

export function watchMySaves(uid: string, onSaves: (saves: Save[], loaded: boolean) => void): () => void {
  let store = stores.get(uid);
  if (!store) {
    const created: Store = { saves: [], loaded: false, subs: new Set(), stop: () => {} };
    created.stop = onSnapshot(
      query(savesOf(uid), orderBy('savedAt', 'desc')),
      snap => {
        created.saves = snap.docs.map(d => ({ id: d.id, ...d.data() } as Save));
        created.loaded = true;
        created.subs.forEach(f => f(created.saves, true));
      },
      () => { created.loaded = true; created.subs.forEach(f => f(created.saves, true)); },
    );
    stores.set(uid, created);
    store = created;
    if (!moved.has(uid)) { moved.add(uid); moveOldReleaseSaves(uid).catch(() => {}); }
  }
  store.subs.add(onSaves);
  onSaves(store.saves, store.loaded);
  return () => {
    const s = stores.get(uid);
    if (!s) return;
    s.subs.delete(onSaves);
    if (s.subs.size === 0) { s.stop(); stores.delete(uid); }
  };
}

// The saved drops and releases on someone's profile, newest first.
export function subscribeToPublicSaves(uid: string, onSaves: (saves: PublicSave[]) => void, max = 50): () => void {
  return onSnapshot(
    query(collection(db, COLLECTIONS.PROFILES, uid, 'publicSaves'), orderBy('savedAt', 'desc'), limit(max)),
    snap => onSaves(snap.docs.map(d => ({ id: d.id, ...d.data() } as PublicSave))),
    () => onSaves([]),
  );
}

// Names for the drops someone saved from private Corners you're also in (the server checks).
export async function fetchSaveCredits(ownerUid: string): Promise<Record<string, { from: string; fromUid: string; postedAt: number }>> {
  try {
    const call = httpsCallable<{ uid: string }, { credits: Record<string, { from: string; fromUid: string; postedAt: number }> }>(getFunctions(app), 'saveCredits');
    return (await call({ uid: ownerUid })).data?.credits ?? {};
  } catch {
    return {};
  }
}

export function subscribeToNotices(uid: string, onNotices: (n: SaveNotice[]) => void): () => void {
  return onSnapshot(
    query(collection(db, COLLECTIONS.PROFILES, uid, 'notices'), orderBy('updatedAt', 'desc'), limit(30)),
    snap => onNotices(snap.docs.map(d => ({ id: d.id, ...d.data() } as SaveNotice))),
    () => onNotices([]),
  );
}

export async function markNoticesSeen(uid: string, notices: SaveNotice[]) {
  const unseen = notices.filter(n => !n.seen);
  if (!unseen.length) return;
  const batch = writeBatch(db);
  unseen.forEach(n => batch.update(doc(db, COLLECTIONS.PROFILES, uid, 'notices', n.id), { seen: true }));
  await batch.commit().catch(() => {});
}

export const clearNotice = (uid: string, id: string) =>
  deleteDoc(doc(db, COLLECTIONS.PROFILES, uid, 'notices', id));

