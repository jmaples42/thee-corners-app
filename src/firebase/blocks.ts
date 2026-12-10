import { Firestore, collection, deleteDoc, doc, onSnapshot, setDoc } from 'firebase/firestore';

// Blocking a person. Saved at profiles/{uid}/blocked/{theirUid}: private to the blocker, and the
// person isn't told. The app leaves their drops, messages, reviews and comments out of what the
// blocker sees (it doesn't delete anything, and they can still see you), until it is undone.
export const blockPerson = (db: Firestore, uid: string, blockedUid: string) =>
  setDoc(doc(db, 'profiles', uid, 'blocked', blockedUid), { createdAt: Date.now() });

export const unblockPerson = (db: Firestore, uid: string, blockedUid: string) =>
  deleteDoc(doc(db, 'profiles', uid, 'blocked', blockedUid));

// One live listener per person, shared by every card on screen, closed with the last of them.
const stores = new Map<string, { uids: Set<string>; subs: Set<(u: Set<string>) => void>; stop: () => void }>();

export function watchBlocked(db: Firestore, uid: string, onUids: (uids: Set<string>) => void): () => void {
  let store = stores.get(uid);
  if (!store) {
    const created = {
      uids: new Set<string>(),
      subs: new Set<(u: Set<string>) => void>(),
      stop: () => {},
    };
    created.stop = onSnapshot(
      collection(db, 'profiles', uid, 'blocked'),
      snap => {
        created.uids = new Set(snap.docs.map(d => d.id));
        created.subs.forEach(f => f(created.uids));
      },
      () => {},
    );
    stores.set(uid, created);
    store = created;
  }
  store.subs.add(onUids);
  onUids(store.uids);
  return () => {
    const s = stores.get(uid);
    if (!s) return;
    s.subs.delete(onUids);
    if (s.subs.size === 0) { s.stop(); stores.delete(uid); }
  };
}
