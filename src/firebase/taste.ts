import { Firestore, deleteDoc, doc, onSnapshot, setDoc } from 'firebase/firestore';
import { TasteEntry, TastePicks, applyPick } from '../utils/tasteGame';

// Your "This or that" ranking: one private doc, profiles/{uid}/taste/picks, holding
// { picks: { albumId: [rating, wins, losses] } }. One doc (not one per album) so opening the game
// is a single read, and a pick is one small write.
const ref = (db: Firestore, uid: string) => doc(db, 'profiles', uid, 'taste', 'picks');

export function subscribeToTaste(
  db: Firestore,
  uid: string,
  onPicks: (picks: TastePicks) => void,
  onError?: () => void,
): () => void {
  return onSnapshot(
    ref(db, uid),
    snap => onPicks((snap.exists() ? (snap.data().picks as TastePicks) : null) ?? {}),
    () => onError?.(),
  );
}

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
