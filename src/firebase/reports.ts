import { Firestore, collection, doc, onSnapshot, setDoc } from 'firebase/firestore';

// Reporting a review, comment, drop, message or person. Saved at profiles/{uid}/reports/{key}: private to the reporter
// (so the app can hide what they reported); the catalog editor gathers everyone's with the admin
// key. 'album' is a review of a catalog album (parentId = album id); 'release' is a comment on a
// weekly release (parentId = release id); 'post' is a drop or message in a corner (parentId = corner
// id); 'user' is a person (parentId and targetId are both their uid).
export type ReportKind = 'album' | 'release' | 'post' | 'user';
export type ReportReason = 'spam' | 'abuse' | 'other';

export const reportKey = (kind: ReportKind, parentId: string, targetId: string) =>
  `${kind}_${parentId}_${targetId}`.replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 200);

export interface ReportInput {
  kind: ReportKind;
  parentId: string;
  targetId: string;
  authorUid: string;
  text: string;
  reason: ReportReason;
}

export async function reportContent(db: Firestore, uid: string, r: ReportInput): Promise<string> {
  const key = reportKey(r.kind, r.parentId, r.targetId);
  await setDoc(doc(db, 'profiles', uid, 'reports', key), {
    kind: r.kind,
    parentId: r.parentId,
    targetId: r.targetId,
    authorUid: r.authorUid,
    // What it said when reported, in case it is edited afterwards.
    text: r.text.slice(0, 1000),
    reason: r.reason,
    createdAt: Date.now(),
  });
  return key;
}

// One live listener per person, shared by every card on screen (a list of comments would
// otherwise open one each). Counted, so it closes when the last card goes away.
const stores = new Map<string, { keys: Set<string>; subs: Set<(k: Set<string>) => void>; stop: () => void }>();

export function watchReported(db: Firestore, uid: string, onKeys: (keys: Set<string>) => void): () => void {
  let store = stores.get(uid);
  if (!store) {
    const created = {
      keys: new Set<string>(),
      subs: new Set<(k: Set<string>) => void>(),
      stop: () => {},
    };
    created.stop = onSnapshot(
      collection(db, 'profiles', uid, 'reports'),
      snap => {
        created.keys = new Set(snap.docs.map(d => d.id));
        created.subs.forEach(f => f(created.keys));
      },
      () => {},
    );
    stores.set(uid, created);
    store = created;
  }
  store.subs.add(onKeys);
  onKeys(store.keys);
  return () => {
    const s = stores.get(uid);
    if (!s) return;
    s.subs.delete(onKeys);
    if (s.subs.size === 0) { s.stop(); stores.delete(uid); }
  };
}
