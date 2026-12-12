import { Firestore, arrayRemove, arrayUnion, deleteDoc, doc, onSnapshot, setDoc } from 'firebase/firestore';
import { Hidden, HiddenKind, NO_HIDDEN, TasteEntry, TastePicks, applyPick } from '../utils/tasteGame';

// Your "Taste. Maker." ranking: one private doc, profiles/{uid}/taste/picks, holding
// { picks: { albumId: [rating, wins, losses] }, hidden: { genres, eras, artists, labels } } (hidden = what
// the person has taken off their taste page). One doc (not one per album) so opening the game
// is a single read, and a pick is one small write.
const ref = (db: Firestore, uid: string) => doc(db, 'profiles', uid, 'taste', 'picks');

export function subscribeToTaste(
  db: Firestore,
  uid: string,
  onPicks: (picks: TastePicks, hidden: Hidden) => void,
  onError?: () => void,
): () => void {
  return onSnapshot(
    ref(db, uid),
    snap => {
      const data = snap.exists() ? snap.data() : null;
      const h = (data?.hidden ?? {}) as Partial<Hidden>;
      const list = (x: unknown) => (Array.isArray(x) ? x.filter((v): v is string => typeof v === 'string') : []);
      onPicks((data?.picks as TastePicks) ?? {}, {
        genres: list(h.genres), eras: list(h.eras), artists: list(h.artists), labels: list(h.labels), albums: list(h.albums),
      });
    },
    () => onError?.(),
  );
}

// Takes one name off the taste page (or puts it back). arrayUnion/arrayRemove, so two taps in a row
// can't overwrite each other.
export const hideTaste = (db: Firestore, uid: string, kind: HiddenKind, name: string) =>
  setDoc(ref(db, uid), { hidden: { [kind]: arrayUnion(name) }, updatedAt: Date.now() }, { merge: true });
export const unhideTaste = (db: Firestore, uid: string, kind: HiddenKind, name: string) =>
  setDoc(ref(db, uid), { hidden: { [kind]: arrayRemove(name) }, updatedAt: Date.now() }, { merge: true });

export { NO_HIDDEN };

// Saves one pick and returns the two new entries so the screen can update at once.
export async function recordPick(
  db: Firestore,
  uid: string,
  current: TastePicks,
  winnerId: string,
  loserId: string,
): Promise<{ [id: string]: TasteEntry }> {
  const { winner, loser } = applyPick(current, winnerId, loserId);
  const changed = { [winnerId]: winner, [loserId]: loser };
  // merge: only these two albums are written; the rest of the ranking is untouched.
  await setDoc(ref(db, uid), { picks: changed, updatedAt: Date.now() }, { merge: true });
  return changed;
}

export const resetTaste = (db: Firestore, uid: string) => deleteDoc(ref(db, uid));
