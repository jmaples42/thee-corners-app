import {
  collection,
  doc,
  addDoc,
  setDoc,
  getDoc,
  getDocs,
  updateDoc,
  deleteDoc,
  arrayUnion,
  arrayRemove,
  increment,
  query,
  orderBy,
  where,
  limit,
  writeBatch,
  onSnapshot,
  collectionGroup,
} from 'firebase/firestore';
import { db, COLLECTIONS } from './config';

// A tile color (see theme/avatar.ts) and optionally an emoji; photos will arrive as another field.
export interface Avatar {
  color?: string;
  emoji?: string;
}

// One of the (up to four) artists pinned to the top of a profile. Name and photo are copied from
// the catalogue search so showing a profile never needs another lookup.
export interface FavoriteArtist {
  id: string;
  name: string;
  image?: string;
}

// An album in someone's collection (profiles/{uid}/collection/{id}); id is the catalogue id.
export interface CollectionAlbum {
  id: string;
  title: string;
  artist: string;
  cover?: string;
  addedAt: number;
}

// What other people can see about someone (profiles/{uid}).
export interface PublicProfile {
  uid: string;
  username: string;
  displayName?: string;
  bio?: string;
  avatar?: Avatar;
  genres: string[];
  favoriteArtists?: FavoriteArtist[];
  // Their Taste. Maker. persona's id (utils/persona.ts), saved when they look at their result; the
  // picks behind it stay private. Absent until they have one.
  persona?: string;
  createdAt: number;
  updatedAt?: number;
}

// The signed-in person as the app holds them: the public profile plus the phone number from their
// own sign-in (never stored on the public profile).
export type UserProfile = PublicProfile & { phoneNumber: string };

export interface LinkMeta {
  title: string;
  thumbnail?: string;
  channel?: string;
  // 'corners' is an album from Corners' own catalog: no outside link, tapping it opens the album's
  // page in the app (albumId is its catalog id, and channel carries the artist).
  source: 'spotify' | 'apple' | 'bandcamp' | 'youtube' | 'soundcloud' | 'corners' | 'other';
  url: string;
  albumId?: string;
  // Bandcamp: the page's own album or track id, which its embeddable player needs.
  embed?: { type: 'album' | 'track'; id: number };
}

export type PostTag = 'On Rotation' | 'Digging This Week' | 'Recent Discovery';

export interface Post {
  id: string;
  cornerId: string;
  uid: string;
  username: string;
  genres: string[];
  text: string;
  link: string;
  linkMeta: LinkMeta;
  // No longer chosen when posting (the picker was removed); older posts still carry one.
  tag?: PostTag;
  reactions: Record<string, string[]>;
  createdAt: number;
  // Posts made before the chat rebuild have no kind; they are all drops.
  kind?: 'drop';
  // Members of the corner tagged with @handle in the note.
  mentions?: string[];
  // The message or drop this one answers (shown as a quote above it); drops don't reply yet.
  replyToId?: string;
}

// A plain chat message. It lives in the same `posts` subcollection as drops (so the same
// member-only rules apply) and is told apart by kind: 'text'.
export interface TextMessage {
  id: string;
  cornerId: string;
  uid: string;
  username: string;
  text: string;
  kind: 'text';
  reactions: Record<string, string[]>;
  createdAt: number;
  // Members of the corner tagged with @handle in the text.
  mentions?: string[];
  // The message or drop this one answers (shown as a quote above it). Only the id is stored, so a
  // deleted, blocked or reported original is never copied into someone else's message.
  replyToId?: string;
  // A take: an opinion about an album from Corners' catalog, shown with a small card that opens the album.
  // It stays a plain text message (kind 'text') so older builds still show the words.
  album?: TakeAlbum;
}

// The album a take is about; what the card needs, so showing it never needs another lookup.
export interface TakeAlbum { id: string; title: string; artist: string; cover?: string }

export type Message = Post | TextMessage;
export const isTextMessage = (m: Message): m is TextMessage => m.kind === 'text';

export interface Corner {
  id: string;
  name: string;
  ownerUid: string;
  memberUids: string[];
  createdAt: number;
  isPublic: boolean;
  lastActivityAt: number;
}

// ─── User ────────────────────────────────────────────────────────────────────

// The pre-profile user record (users/{uid}); only read so an older account can be migrated.
export const getLegacyUser = async (uid: string): Promise<{ username: string; genres: string[]; createdAt: number } | null> => {
  const snap = await getDoc(doc(db, COLLECTIONS.USERS, uid));
  return snap.exists() ? (snap.data() as { username: string; genres: string[]; createdAt: number }) : null;
};

// ─── Corners ─────────────────────────────────────────────────────────────────

export const createCorner = async (corner: Omit<Corner, 'id'>): Promise<string> => {
  const ref = await addDoc(collection(db, COLLECTIONS.CORNERS), corner);
  return ref.id;
};

// Older corners have no isPublic field: they are private.
const toCorner = (id: string, data: any): Corner => ({ id, ...data, isPublic: data.isPublic === true } as Corner);

export const subscribeToUserCorners = (
  uid: string,
  onCorners: (corners: Corner[]) => void
): (() => void) => {
  const q = query(
    collection(db, COLLECTIONS.CORNERS),
    where('memberUids', 'array-contains', uid),
    orderBy('lastActivityAt', 'desc')
  );
  return onSnapshot(q, snap => {
    onCorners(snap.docs.map(d => toCorner(d.id, d.data())));
  });
};

// The newest-active public corners, for anyone to browse.
export const subscribeToPublicCorners = (
  onCorners: (corners: Corner[]) => void,
  onError?: (e: Error) => void
): (() => void) => {
  const q = query(
    collection(db, COLLECTIONS.CORNERS),
    where('isPublic', '==', true),
    orderBy('lastActivityAt', 'desc'),
    limit(60)
  );
  return onSnapshot(q, snap => onCorners(snap.docs.map(d => toCorner(d.id, d.data()))), onError);
};

// One corner, live (people join, the owner flips it public). Null if it can no longer be read.
export const subscribeToCorner = (
  cornerId: string,
  onCorner: (corner: Corner | null) => void
): (() => void) =>
  onSnapshot(
    doc(db, COLLECTIONS.CORNERS, cornerId),
    snap => onCorner(snap.exists() ? toCorner(snap.id, snap.data()) : null),
    () => onCorner(null)
  );

// ─── Asking to join a public corner ──────────────────────────────────────────
// One request per person at corners/{id}/joinRequests/{uid}. Only the owner can approve:
// that adds them to the corner and clears the request in one batch.

export interface JoinRequest {
  uid: string;
  username: string;
  createdAt: number;
}

const requestRef = (cornerId: string, uid: string) => doc(db, COLLECTIONS.CORNERS, cornerId, 'joinRequests', uid);

export const requestToJoin = async (cornerId: string, uid: string, username: string): Promise<void> => {
  await setDoc(requestRef(cornerId, uid), { uid, username, createdAt: Date.now() });
};

// Withdraw your own request, or (as the owner) turn someone's down.
export const removeJoinRequest = async (cornerId: string, uid: string): Promise<void> => {
  await deleteDoc(requestRef(cornerId, uid));
};

export const approveJoinRequest = async (cornerId: string, uid: string): Promise<void> => {
  const batch = writeBatch(db);
  batch.update(doc(db, COLLECTIONS.CORNERS, cornerId), { memberUids: arrayUnion(uid) });
  batch.delete(requestRef(cornerId, uid));
  await batch.commit();
};

// Whether you have asked to join this corner and are waiting.
export const subscribeToMyJoinRequest = (
  cornerId: string,
  uid: string,
  onPending: (pending: boolean) => void
): (() => void) =>
  onSnapshot(requestRef(cornerId, uid), snap => onPending(snap.exists()), () => onPending(false));

// The owner's view: everyone waiting to get in, oldest first.
export const subscribeToJoinRequests = (
  cornerId: string,
  onRequests: (requests: JoinRequest[]) => void
): (() => void) =>
  onSnapshot(
    query(collection(db, COLLECTIONS.CORNERS, cornerId, 'joinRequests'), orderBy('createdAt', 'asc')),
    snap => onRequests(snap.docs.map(d => d.data() as JoinRequest)),
    () => onRequests([])
  );

// ─── Corner invites ──────────────────────────────────────────────────────────
// An invite is keyed by the invitee's phone number (E.164), not a uid, so it works
// whether or not they have the app yet: whoever signs in with that number sees it.
// Joining is always the invitee's own tap — security rules only let a member's
// corner update leave memberUids alone, and only an invitee add themselves.

export interface Invite {
  id: string; // `${phone}_${cornerId}`, or `${inviteeUid}_${cornerId}` for someone already in Corners
  cornerId: string;
  cornerName: string;
  // Either a phone number, or (when the owner approved a member's recommendation of someone already
  // in Corners, whose number stays private) their account.
  phone?: string;
  inviteeUid?: string;
  inviteeUsername?: string;
  invitedByUid: string;
  invitedByUsername: string;
  createdAt: number;
}

const inviteDocId = (phone: string, cornerId: string) => `${phone}_${cornerId}`;

export const createInvites = async (
  corner: { id: string; name: string },
  inviter: { uid: string; username: string },
  phones: string[]
): Promise<void> => {
  const batch = writeBatch(db);
  phones.forEach(phone => {
    batch.set(doc(db, COLLECTIONS.INVITES, inviteDocId(phone, corner.id)), {
      cornerId: corner.id,
      cornerName: corner.name,
      phone,
      invitedByUid: inviter.uid,
      invitedByUsername: inviter.username,
      createdAt: Date.now(),
    });
  });
  await batch.commit();
};

// The same invites, read once (first-run setup decides which intro to show). Either half failing
// counts as no invites there, so a bad read never blocks getting in.
export const getMyInvites = async (phone: string, uid: string): Promise<Invite[]> => {
  const read = (q: ReturnType<typeof query>) =>
    getDocs(q).then(snap => snap.docs.map(d => ({ id: d.id, ...(d.data() as object) } as Invite))).catch(() => [] as Invite[]);
  const [byPhone, byUid] = await Promise.all([
    phone ? read(query(collection(db, COLLECTIONS.INVITES), where('phone', '==', phone))) : Promise.resolve([] as Invite[]),
    read(query(collection(db, COLLECTIONS.INVITES), where('inviteeUid', '==', uid))),
  ]);
  return [...byPhone, ...byUid].sort((a, b) => b.createdAt - a.createdAt);
};

// One corner, read once. Null if it's gone or you can't read it.
export const getCorner = async (cornerId: string): Promise<Corner | null> => {
  try {
    const snap = await getDoc(doc(db, COLLECTIONS.CORNERS, cornerId));
    return snap.exists() ? toCorner(snap.id, snap.data()) : null;
  } catch {
    return null;
  }
};

// What's trending across Corners this week. Written each hour by the computeTrends function (see
// functions/trendsCore.js): only totals of Corners and catalog names, plus drops from public Corners.
export interface TrendAlbum { id: string; title: string; artist: string; cover?: string; corners: number }
export interface TrendArtist { name: string; cover?: string; corners: number }
// A sound is a genre or mood counted from the music posted; a topic is something people are talking
// about (hand-picked for now). Older summaries put sounds under topics, with a kind.
export interface TrendSound { name: string; kind: 'genre' | 'mood'; corners: number }
export interface TrendTopic { name: string; corners: number; kind?: 'genre' | 'mood' }
// A drop as the trends show it; cornerName only on public Corners' drops. score = how many other
// people reacted or replied.
export interface TrendDrop {
  cornerId: string; postId: string; uid: string; username: string; text: string; createdAt: number; score: number;
  cornerName?: string;
  link?: string; linkMeta?: LinkMeta;
  album?: TakeAlbum;
}
// Something said in a public Corner that others answered. Hand-made samples have no uid or cornerId,
// so their names aren't links.
export interface TrendTake {
  postId: string; text: string; username: string; cornerName?: string; uid?: string; cornerId?: string;
  score: number; createdAt: number;
}
export interface Trends {
  windowDays: number; minCorners: number; updatedAt: number;
  albums: TrendAlbum[]; artists: TrendArtist[]; topics: TrendTopic[]; sounds?: TrendSound[]; publicDrops: TrendDrop[];
  publicTakes?: TrendTake[];
}
// "Your drop of … is trending in N Corners."
export interface TrendNudge {
  kind: 'album' | 'artist'; title: string; artist?: string; albumId?: string; cover?: string; corners: number;
}

export const subscribeToTrends = (onTrends: (t: Trends | null) => void): (() => void) =>
  onSnapshot(doc(db, 'trends', 'current'), snap => onTrends(snap.exists() ? (snap.data() as Trends) : null), () => onTrends(null));

// The most-answered drops of one Corner this week (members only, or anyone for a public Corner).
export const subscribeToCornerTopDrops = (cornerId: string, onDrops: (d: TrendDrop[]) => void): (() => void) =>
  onSnapshot(
    doc(db, COLLECTIONS.CORNERS, cornerId, 'trendStats', 'week'),
    snap => onDrops(snap.exists() ? ((snap.data().topDrops ?? []) as TrendDrop[]) : []),
    () => onDrops([]),
  );

export const subscribeToMyTrendNudge = (uid: string, onNudge: (n: TrendNudge | null) => void): (() => void) =>
  onSnapshot(
    doc(db, 'profiles', uid, 'trendNudges', 'current'),
    snap => onNudge(snap.exists() ? (snap.data() as TrendNudge) : null),
    () => onNudge(null),
  );

// Invites addressed to your number and invites addressed to your account, together.
export const subscribeToMyInvites = (
  phone: string,
  uid: string,
  onInvites: (invites: Invite[]) => void
): (() => void) => {
  let byPhone: Invite[] = [];
  let byUid: Invite[] = [];
  const emit = () => onInvites([...byPhone, ...byUid].sort((a, b) => b.createdAt - a.createdAt));
  const toInvites = (snap: any) => snap.docs.map((d: any) => ({ id: d.id, ...d.data() } as Invite));
  const unsubPhone = phone
    ? onSnapshot(
        query(collection(db, COLLECTIONS.INVITES), where('phone', '==', phone), orderBy('createdAt', 'desc')),
        snap => { byPhone = toInvites(snap); emit(); }
      )
    : () => {};
  const unsubUid = onSnapshot(
    query(collection(db, COLLECTIONS.INVITES), where('inviteeUid', '==', uid)),
    snap => { byUid = toInvites(snap); emit(); },
    () => { byUid = []; emit(); }
  );
  return () => { unsubPhone(); unsubUid(); };
};

export const acceptInvite = async (invite: Invite, uid: string): Promise<void> => {
  const batch = writeBatch(db);
  batch.update(doc(db, COLLECTIONS.CORNERS, invite.cornerId), { memberUids: arrayUnion(uid) });
  batch.delete(doc(db, COLLECTIONS.INVITES, invite.id));
  await batch.commit();
};

export const declineInvite = async (invite: Invite): Promise<void> => {
  await deleteDoc(doc(db, COLLECTIONS.INVITES, invite.id));
};

// Invites the owner has sent for a corner that nobody has accepted yet.
export const subscribeToSentInvites = (
  cornerId: string,
  inviterUid: string,
  onInvites: (invites: Invite[]) => void
): (() => void) =>
  onSnapshot(
    query(
      collection(db, COLLECTIONS.INVITES),
      where('invitedByUid', '==', inviterUid),
      where('cornerId', '==', cornerId)
    ),
    snap => onInvites(snap.docs.map(d => ({ id: d.id, ...d.data() } as Invite)).sort((a, b) => a.createdAt - b.createdAt)),
    () => onInvites([])
  );

// ─── Recommending people to a private corner's owner ─────────────────────────
// A member (not the owner) suggests someone; only the owner and that member can see it. If the
// owner says yes, the person gets an ordinary invitation and still has to accept it themselves.
// One doc per suggested person: `u_${uid}` for someone already in Corners, `p_${phone}` for anyone else.

export interface Recommendation {
  id: string;
  byUid: string;
  byUsername: string;
  createdAt: number;
  targetUid?: string;
  targetUsername?: string;
  phone?: string;
  name?: string; // the contact's name, if it was picked from contacts
}

export type RecommendTarget =
  | { kind: 'user'; uid: string; username: string }
  | { kind: 'phone'; phone: string; name?: string };

const recsRef = (cornerId: string) => collection(db, COLLECTIONS.CORNERS, cornerId, 'recommendations');

export const recommendationId = (t: RecommendTarget) => (t.kind === 'user' ? `u_${t.uid}` : `p_${t.phone}`);

export const recommendPeople = async (
  cornerId: string,
  by: { uid: string; username: string },
  targets: RecommendTarget[]
): Promise<void> => {
  const batch = writeBatch(db);
  targets.forEach(t => {
    const base = { byUid: by.uid, byUsername: by.username, createdAt: Date.now() };
    batch.set(
      doc(recsRef(cornerId), recommendationId(t)),
      t.kind === 'user'
        ? { ...base, targetUid: t.uid, targetUsername: t.username }
        : { ...base, phone: t.phone, ...(t.name ? { name: t.name.slice(0, 60) } : {}) }
    );
  });
  await batch.commit();
};

// Take one back (as the member who made it) or turn it down (as the owner).
export const removeRecommendation = async (cornerId: string, recId: string): Promise<void> => {
  await deleteDoc(doc(recsRef(cornerId), recId));
};

// The owner says yes: the person is invited and the recommendation is cleared, in one batch.
export const approveRecommendation = async (
  corner: { id: string; name: string },
  owner: { uid: string; username: string },
  rec: Recommendation
): Promise<void> => {
  const batch = writeBatch(db);
  const base = { cornerId: corner.id, cornerName: corner.name, invitedByUid: owner.uid, invitedByUsername: owner.username, createdAt: Date.now() };
  if (rec.targetUid) {
    batch.set(doc(db, COLLECTIONS.INVITES, `${rec.targetUid}_${corner.id}`), {
      ...base, inviteeUid: rec.targetUid, inviteeUsername: rec.targetUsername ?? '',
    });
  } else if (rec.phone) {
    batch.set(doc(db, COLLECTIONS.INVITES, inviteDocId(rec.phone, corner.id)), { ...base, phone: rec.phone });
  }
  batch.delete(doc(recsRef(corner.id), rec.id));
  await batch.commit();
};

const toRecs = (snap: any): Recommendation[] =>
  snap.docs.map((d: any) => ({ id: d.id, ...d.data() } as Recommendation)).sort((a: Recommendation, b: Recommendation) => a.createdAt - b.createdAt);

// The owner's view: everything members have suggested, oldest first.
export const subscribeToRecommendations = (
  cornerId: string,
  onRecs: (recs: Recommendation[]) => void
): (() => void) => onSnapshot(recsRef(cornerId), snap => onRecs(toRecs(snap)), () => onRecs([]));

// A member's view: just their own suggestions.
export const subscribeToMyRecommendations = (
  cornerId: string,
  uid: string,
  onRecs: (recs: Recommendation[]) => void
): (() => void) =>
  onSnapshot(query(recsRef(cornerId), where('byUid', '==', uid)), snap => onRecs(toRecs(snap)), () => onRecs([]));

// ─── Corner Posts (subcollection) ────────────────────────────────────────────

export const createCornerPost = async (
  cornerId: string,
  post: Omit<Post, 'id'>
): Promise<string> => {
  const ref = await addDoc(
    collection(db, COLLECTIONS.CORNERS, cornerId, 'posts'),
    post
  );
  await updateDoc(doc(db, COLLECTIONS.CORNERS, cornerId), {
    lastActivityAt: Date.now(),
  });
  return ref.id;
};

// Everything in the corner's thread, newest first: drops and plain messages.
export const subscribeToCornerMessages = (
  cornerId: string,
  onMessages: (messages: Message[]) => void
): (() => void) => {
  const q = query(
    collection(db, COLLECTIONS.CORNERS, cornerId, 'posts'),
    orderBy('createdAt', 'desc')
  );
  return onSnapshot(q, snap => {
    onMessages(snap.docs.map(d => ({ id: d.id, ...d.data() } as Message)));
  });
};

// The newest few messages in a corner (for the Corners tab's "Latest" preview). A few, not one, so
// the preview can skip messages from people you've blocked or reported. Errors (say you were just
// removed from the corner) report an empty list rather than throwing.
export const subscribeToLatestMessages = (
  cornerId: string,
  count: number,
  onMessages: (messages: Message[]) => void
): (() => void) => {
  const q = query(
    collection(db, COLLECTIONS.CORNERS, cornerId, 'posts'),
    orderBy('createdAt', 'desc'),
    limit(count)
  );
  return onSnapshot(
    q,
    snap => onMessages(snap.docs.map(d => ({ id: d.id, ...d.data() } as Message))),
    () => onMessages([])
  );
};

// Just the drops (what profiles show); plain chat messages are left out.
export const subscribeToCornerPosts = (
  cornerId: string,
  onPosts: (posts: Post[]) => void
): (() => void) =>
  subscribeToCornerMessages(cornerId, messages => {
    onPosts(messages.filter((m): m is Post => !isTextMessage(m)));
  });

export const createCornerMessage = async (
  cornerId: string,
  message: Pick<TextMessage, 'uid' | 'username' | 'text' | 'mentions' | 'replyToId' | 'album'>
): Promise<void> => {
  await addDoc(collection(db, COLLECTIONS.CORNERS, cornerId, 'posts'), {
    cornerId,
    uid: message.uid,
    username: message.username,
    text: message.text,
    ...(message.mentions?.length ? { mentions: message.mentions } : {}),
    ...(message.replyToId ? { replyToId: message.replyToId } : {}),
    // Firestore refuses undefined fields, so a missing cover is left out.
    ...(message.album ? { album: { id: message.album.id, title: message.album.title, artist: message.album.artist, ...(message.album.cover ? { cover: message.album.cover } : {}) } } : {}),
    kind: 'text',
    reactions: {},
    createdAt: Date.now(),
  });
  await updateDoc(doc(db, COLLECTIONS.CORNERS, cornerId), { lastActivityAt: Date.now() });
};

export const toggleReaction = async (
  cornerId: string,
  postId: string,
  emoji: string,
  uid: string,
  hasReacted: boolean
): Promise<void> => {
  const ref = doc(db, COLLECTIONS.CORNERS, cornerId, 'posts', postId);
  await updateDoc(ref, {
    [`reactions.${emoji}`]: hasReacted ? arrayRemove(uid) : arrayUnion(uid),
  });
};

// ─── Releases (Browse) ────────────────────────────────────────────────────────

export interface ReleaseLinks {
  spotify?: string;
  bandcamp?: string;
  appleMusic?: string;
  youtube?: string;
}

export interface EditorsTake {
  uid: string;
  username: string;
  text: string;
  isEssential?: boolean;
}

// Manually curated, same pattern as EditorsTake — there's no live critic-
// aggregation pipeline (see corners.thefanlab.com's ops.html for that
// still-unbuilt idea), so this is entered by hand per release, per outlet.
export interface CriticsHighlight {
  publication: string;
  quote: string;
  score?: string;
  url?: string;
}

// A single standout user comment, hand-picked (or later, auto-picked by
// reaction count) and denormalized onto the release — same shape as
// EditorsTake so both render the same way, just attributed differently.
export interface UserHighlight {
  uid: string;
  username: string;
  text: string;
}

// Set on releases that belong to a year-end-style "Best of" list. These live in
// the same collection as weekly picks; their weekOf is the real release Friday,
// so the latest-week Browse query never surfaces them as "this week".
export interface BestOf {
  year: number;
  rank: number;
  metacriticScore: number;
}

export interface Release {
  id: string;
  weekOf: string;
  artist: string;
  title: string;
  coverArtUrl: string;
  format: 'LP' | 'EP' | 'Single';
  tier: 'indie' | 'major';
  genres: string[];
  trackCount?: number;
  label?: string;
  blurb: string;
  releaseDate: number;
  links: ReleaseLinks;
  sampleTrackTitle?: string;
  sampleUrl?: string;
  editorsTake?: EditorsTake;
  criticsHighlight?: CriticsHighlight;
  userHighlight?: UserHighlight;
  bestOf?: BestOf;
  isFeatured: boolean;
  stillInRotation?: boolean;
  commentCount: number;
  createdAt: number;
  publishedBy: string;
}

// Queries the latest published batch as of `onOrBeforeDate` rather than an exact
// weekOf match, so a client-side date bug degrades to "shows last week's picks"
// instead of "shows nothing" (see commit 34606cd for the outage this replaces).
export const subscribeToLatestReleases = (
  onOrBeforeDate: string,
  onReleases: (releases: Release[]) => void
): (() => void) => {
  const q = query(
    collection(db, COLLECTIONS.RELEASES),
    where('weekOf', '<=', onOrBeforeDate),
    orderBy('weekOf', 'desc'),
    orderBy('isFeatured', 'desc'),
    limit(50)
  );
  return onSnapshot(q, snap => {
    const docs = snap.docs.map(d => ({ id: d.id, ...d.data() } as Release)).filter(r => !r.bestOf);
    const latestWeekOf = docs[0]?.weekOf;
    onReleases(latestWeekOf ? docs.filter(r => r.weekOf === latestWeekOf) : []);
  });
};

// Weeks that have a published issue, newest first (see the `issues` collection,
// written by scripts/publish-releases.ts).
export const subscribeToIssues = (onIssues: (weeks: string[]) => void): (() => void) => {
  const q = query(collection(db, COLLECTIONS.ISSUES), orderBy('weekOf', 'desc'));
  return onSnapshot(q, snap => {
    onIssues(snap.docs.map(d => d.data().weekOf as string));
  });
};

// One specific week's picks, for browsing past issues.
export const subscribeToWeekReleases = (
  weekOf: string,
  onReleases: (releases: Release[]) => void
): (() => void) => {
  const q = query(
    collection(db, COLLECTIONS.RELEASES),
    where('weekOf', '==', weekOf),
    orderBy('isFeatured', 'desc')
  );
  return onSnapshot(q, snap => {
    onReleases(snap.docs.map(d => ({ id: d.id, ...d.data() } as Release)).filter(r => !r.bestOf));
  });
};

// Every release (all weeks plus Best-of), cached briefly — search filters this
// on the device, since Firestore has no text search. ~15 docs per week keeps
// this small; revisit if the collection grows into the thousands.
let allReleasesCache: { at: number; releases: Release[] } | null = null;

export const getAllReleases = async (): Promise<Release[]> => {
  if (allReleasesCache && Date.now() - allReleasesCache.at < 5 * 60 * 1000) {
    return allReleasesCache.releases;
  }
  const snap = await getDocs(collection(db, COLLECTIONS.RELEASES));
  const releases = snap.docs.map(d => ({ id: d.id, ...d.data() } as Release));
  allReleasesCache = { at: Date.now(), releases };
  return releases;
};

export const subscribeToBestOf = (
  year: number,
  onReleases: (releases: Release[]) => void
): (() => void) => {
  const q = query(
    collection(db, COLLECTIONS.RELEASES),
    where('bestOf.year', '==', year),
    orderBy('bestOf.rank', 'asc')
  );
  return onSnapshot(q, snap => {
    onReleases(snap.docs.map(d => ({ id: d.id, ...d.data() } as Release)));
  });
};

export const getRelease = async (releaseId: string): Promise<Release | null> => {
  const snap = await getDoc(doc(db, COLLECTIONS.RELEASES, releaseId));
  return snap.exists() ? ({ id: snap.id, ...snap.data() } as Release) : null;
};

// ─── Saved Releases ("Save to my Corners") ──────────────────────────────────────
// A personal bookmark list, not a post into any specific group chat. Doc id is
// `${uid}_${releaseId}` so saving twice is idempotent and rules can check
// ownership without a lookup.

export interface SavedRelease {
  uid: string;
  releaseId: string;
  savedAt: number;
}

const savedReleaseId = (uid: string, releaseId: string) => `${uid}_${releaseId}`;

export const saveRelease = async (uid: string, releaseId: string): Promise<void> => {
  await setDoc(doc(db, COLLECTIONS.SAVED_RELEASES, savedReleaseId(uid, releaseId)), {
    uid,
    releaseId,
    savedAt: Date.now(),
  });
};

export const unsaveRelease = async (uid: string, releaseId: string): Promise<void> => {
  await deleteDoc(doc(db, COLLECTIONS.SAVED_RELEASES, savedReleaseId(uid, releaseId)));
};

export const subscribeToSavedReleases = (
  uid: string,
  onSaved: (saved: SavedRelease[]) => void
): (() => void) => {
  const q = query(
    collection(db, COLLECTIONS.SAVED_RELEASES),
    where('uid', '==', uid),
    orderBy('savedAt', 'desc')
  );
  return onSnapshot(q, snap => {
    onSaved(snap.docs.map(d => d.data() as SavedRelease));
  });
};

// ─── Release Comments (subcollection) ───────────────────────────────────────────

export interface ReleaseComment {
  id: string;
  releaseId: string;
  uid: string;
  username: string;
  text: string;
  createdAt: number;
  editedAt?: number;
  parentId?: string | null;
  reactions: Record<string, string[]>;
  isHidden?: boolean;
}

export const createReleaseComment = async (
  releaseId: string,
  comment: Omit<ReleaseComment, 'id'>
): Promise<string> => {
  const ref = await addDoc(
    collection(db, COLLECTIONS.RELEASES, releaseId, 'comments'),
    comment
  );
  await updateDoc(doc(db, COLLECTIONS.RELEASES, releaseId), {
    commentCount: increment(1),
  });
  return ref.id;
};

export const subscribeToReleaseComments = (
  releaseId: string,
  onComments: (comments: ReleaseComment[]) => void
): (() => void) => {
  const q = query(
    collection(db, COLLECTIONS.RELEASES, releaseId, 'comments'),
    orderBy('createdAt', 'asc')
  );
  return onSnapshot(q, snap => {
    onComments(
      snap.docs
        .map(d => ({ id: d.id, ...d.data() } as ReleaseComment))
        .filter(c => !c.isHidden)
    );
  });
};

export const updateReleaseComment = async (
  releaseId: string,
  commentId: string,
  text: string
): Promise<void> => {
  await updateDoc(doc(db, COLLECTIONS.RELEASES, releaseId, 'comments', commentId), {
    text,
    editedAt: Date.now(),
  });
};

export const subscribeToCommentsByUser = (
  uid: string,
  onComments: (comments: ReleaseComment[]) => void
): (() => void) => {
  const q = query(
    collectionGroup(db, 'comments'),
    where('uid', '==', uid),
    orderBy('createdAt', 'desc')
  );
  return onSnapshot(q, snap => {
    onComments(
      snap.docs
        .map(d => ({ id: d.id, ...d.data() } as ReleaseComment))
        .filter(c => !c.isHidden)
    );
  });
};

export const toggleCommentReaction = async (
  releaseId: string,
  commentId: string,
  emoji: string,
  uid: string,
  hasReacted: boolean
): Promise<void> => {
  const ref = doc(db, COLLECTIONS.RELEASES, releaseId, 'comments', commentId);
  await updateDoc(ref, {
    [`reactions.${emoji}`]: hasReacted ? arrayRemove(uid) : arrayUnion(uid),
  });
};

export const deleteReleaseComment = async (
  releaseId: string,
  commentId: string
): Promise<void> => {
  await deleteDoc(doc(db, COLLECTIONS.RELEASES, releaseId, 'comments', commentId));
  await updateDoc(doc(db, COLLECTIONS.RELEASES, releaseId), {
    commentCount: increment(-1),
  });
};

// ─── Mock data (dev only) ────────────────────────────────────────────────────

export const MOCK_UID = 'dev-uid-me';

export const MOCK_CORNERS: Corner[] = [
  {
    id: 'corner-1',
    name: 'Late Night Listening',
    ownerUid: MOCK_UID,
    memberUids: [MOCK_UID, 'uid-clara', 'uid-felix'],
    createdAt: Date.now() - 7 * 86400000,
    isPublic: false,
    lastActivityAt: Date.now() - 2 * 3600000,
  },
  {
    id: 'corner-2',
    name: 'Heavy Rotation',
    ownerUid: 'uid-felix',
    memberUids: ['uid-felix', MOCK_UID, 'uid-priya'],
    createdAt: Date.now() - 14 * 86400000,
    isPublic: false,
    lastActivityAt: Date.now() - 86400000,
  },
];

export const MOCK_POSTS: Post[] = [
  {
    id: 'seed-1',
    cornerId: 'corner-1',
    uid: 'uid-clara',
    username: 'cinder_clara',
    genres: ['shoegaze', 'psych'],
    text: "Been on a loop with this for three days. The way the guitars just dissolve into each other around the 4-minute mark — I stopped what I was doing and just stood in my kitchen.",
    link: 'https://open.spotify.com/track/example1',
    linkMeta: { title: 'Slowdive — Alison', source: 'spotify', url: 'https://open.spotify.com/track/example1' },
    tag: 'On Rotation',
    reactions: { '🔥': ['uid-felix', 'uid-marco'], '🫀': ['uid-priya'] },
    createdAt: Date.now() - 2 * 3600000,
  },
  {
    id: 'seed-2',
    cornerId: 'corner-1',
    uid: 'uid-felix',
    username: 'felix_wax',
    genres: ['doom', 'metal'],
    text: "First Church of the Electric Funeral. This riff is load-bearing. Everything else is scaffolding.",
    link: 'https://electricwizard.bandcamp.com/track/funeralopolis',
    linkMeta: { title: 'Electric Wizard — Funeralopolis', source: 'bandcamp', url: 'https://electricwizard.bandcamp.com/track/funeralopolis' },
    tag: 'On Rotation',
    reactions: { '🔥': ['uid-clara'], '🐘': ['uid-marco', 'uid-priya'] },
    createdAt: Date.now() - 5 * 3600000,
  },
  {
    id: 'seed-3',
    cornerId: 'corner-1',
    uid: 'uid-priya',
    username: 'prairie_priya',
    genres: ['alt-country', 'americana'],
    text: "Gillian Welch just makes me want to sit on a porch I've never had in a town I've never lived in.",
    link: 'https://www.youtube.com/watch?v=example3',
    linkMeta: { title: 'Gillian Welch — Everything Is Free (Live)', source: 'youtube', url: 'https://www.youtube.com/watch?v=example3' },
    tag: 'Digging This Week',
    reactions: { '🫀': ['uid-felix', 'uid-clara'] },
    createdAt: Date.now() - 9 * 3600000,
  },
];
