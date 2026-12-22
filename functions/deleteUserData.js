/**
 * Deletes what one person has made in Corners. Two modes:
 *
 *   'content'  Everything they created or curated, but the account stays: their corner posts, comments on
 *              weekly releases, album reviews, collection, suggestions, taste picks, saved releases, My Saves
 *              (theirs, and other people's saves of their posts), notices, the reactions they left, reports
 *              that quote their words, and the profile's bio and favorite artists. Their handle, sign-in,
 *              corners and invites are left alone.
 *   'account'  All of the above, and the account itself: they leave every corner (a corner they own passes
 *              to its longest-standing member, or is deleted if nobody else is in it), their join requests,
 *              invites they sent and invites sent to their number, their handle, profile, private lists
 *              (blocks, reports they filed), the legacy users/ record, and finally the sign-in.
 *
 * Safe to run again: every step only removes what is still there, and the sign-in goes last, so a run that
 * stopped partway can be retried by the same person. Written against the Admin SDK (rules don't apply).
 *
 * Not touched, on purpose: other people's posts that @mention them (their words, not this person's), and
 * the private block lists other people keep.
 */
const { FieldPath, FieldValue } = require('firebase-admin/firestore');
const { removeSavesFrom } = require('./saves');

const PAGE = 400;

// Deletes every doc a query returns, page by page. Returns how many.
async function deleteQuery(db, query) {
  let n = 0;
  for (;;) {
    const snap = await query.limit(PAGE).get();
    if (snap.empty) return n;
    const batch = db.batch();
    snap.docs.forEach(d => batch.delete(d.ref));
    await batch.commit();
    n += snap.size;
    if (snap.size < PAGE) return n;
  }
}

// The update arguments (field path, value, field path, value…) that take uid out of every reactions list
// on a doc ({ "❤️": [uid, uid], … }); empty when there is nothing to remove. A list, not an object,
// because object keys would turn the field paths into plain text.
function reactionPatch(data, uid) {
  const args = [];
  const r = data.reactions;
  if (r && typeof r === 'object') {
    for (const [emoji, list] of Object.entries(r)) {
      if (Array.isArray(list) && list.includes(uid)) args.push(new FieldPath('reactions', emoji), FieldValue.arrayRemove(uid));
    }
  }
  return args;
}

async function removeReactions(db, query, uid) {
  let n = 0, last = null;
  for (;;) {
    let q = query.orderBy(FieldPath.documentId()).limit(PAGE);
    if (last) q = q.startAfter(last);
    const snap = await q.get();
    if (snap.empty) return n;
    const batch = db.batch();
    let writes = 0;
    for (const d of snap.docs) {
      const args = reactionPatch(d.data(), uid);
      if (args.length) {
        batch.update(d.ref, ...args);
        writes++;
      }
    }
    if (writes) await batch.commit();
    n += writes;
    last = snap.docs[snap.docs.length - 1];
    if (snap.size < PAGE) return n;
  }
}

async function deleteContent(db, uid, out) {
  // Posts in corners (and the reactions they left on other people's posts, in the corners they are in).
  out.posts = await deleteQuery(db, db.collectionGroup('posts').where('uid', '==', uid));
  const corners = await db.collection('corners').where('memberUids', 'array-contains', uid).get();
  out.reactions = 0;
  for (const c of corners.docs) out.reactions += await removeReactions(db, c.ref.collection('posts'), uid);

  // Comments on weekly releases: delete, then keep each release's comment count honest.
  const comments = await db.collectionGroup('comments').where('uid', '==', uid).get();
  const perRelease = new Map();
  for (const d of comments.docs) {
    const parent = d.ref.parent.parent;
    if (parent && parent.parent && parent.parent.id === 'releases') perRelease.set(parent.path, (perRelease.get(parent.path) || 0) + 1);
  }
  out.comments = comments.size;
  for (let i = 0; i < comments.docs.length; i += PAGE) {
    const batch = db.batch();
    comments.docs.slice(i, i + PAGE).forEach(d => batch.delete(d.ref));
    await batch.commit();
  }
  for (const [path, n] of perRelease) {
    await db.doc(path).update({ commentCount: FieldValue.increment(-n) }).catch(() => {});   // the release may be gone
  }
  out.reactions += await removeReactions(db, db.collectionGroup('comments'), uid);

  out.reviews = await deleteQuery(db, db.collectionGroup('reviews').where('uid', '==', uid));
  out.saved = await deleteQuery(db, db.collection('savedReleases').where('uid', '==', uid));
  // Other people's saves of what they posted (a deleted drop or take leaves everyone's My Saves).
  out.savedByOthers = await removeSavesFrom(db, uid);

  // Reports other people filed that quote what this person wrote.
  out.reports = await deleteQuery(db, db.collectionGroup('reports').where('authorUid', '==', uid));

  // People they recommended to a corner's owner (the recommendation is theirs).
  out.recommendations = await deleteQuery(db, db.collectionGroup('recommendations').where('byUid', '==', uid));

  // Collection, suggestions and taste picks.
  const profile = db.doc(`profiles/${uid}`);
  out.lists = 0;
  for (const name of ['collection', 'suggestions', 'taste', 'saves', 'publicSaves']) {
    const before = (await profile.collection(name).count().get()).data().count;
    await db.recursiveDelete(profile.collection(name));
    out.lists += before;
  }
  // The "your drop is trending" note, which pointed at their posts.
  await db.recursiveDelete(profile.collection('trendNudges'));
  // Notices about their posts ("Someone saved your drop").
  await db.recursiveDelete(profile.collection('notices'));
}

async function deleteAccount(db, auth, uid, out) {
  // Corners: leave them all. A corner someone else is in survives; one this person was alone in does not.
  const corners = await db.collection('corners').where('memberUids', 'array-contains', uid).get();
  out.cornersLeft = 0; out.cornersPassedOn = 0; out.cornersDeleted = 0;
  for (const c of corners.docs) {
    const data = c.data();
    const others = (data.memberUids || []).filter(m => m !== uid);
    if (!others.length) {
      await deleteQuery(db, db.collection('invites').where('cornerId', '==', c.id));
      await db.recursiveDelete(c.ref);
      out.cornersDeleted++;
    } else {
      const update = { memberUids: others };
      if (data.ownerUid === uid) { update.ownerUid = others[0]; out.cornersPassedOn++; }
      await c.ref.update(update);
      out.cornersLeft++;
    }
  }
  await deleteQuery(db, db.collectionGroup('joinRequests').where('uid', '==', uid));
  // Recommendations naming them, and invites addressed to their account (as opposed to their number).
  await deleteQuery(db, db.collectionGroup('recommendations').where('targetUid', '==', uid));

  // Invites they sent, and invites sent to their number.
  out.invites = await deleteQuery(db, db.collection('invites').where('invitedByUid', '==', uid));
  let phone = null;
  try { phone = (await auth.getUser(uid)).phoneNumber || null; } catch { /* already gone */ }
  const legacy = await db.doc(`users/${uid}`).get();
  if (!phone && legacy.exists) phone = legacy.data().phoneNumber || null;
  if (phone) out.invites += await deleteQuery(db, db.collection('invites').where('phone', '==', phone));
  out.invites += await deleteQuery(db, db.collection('invites').where('inviteeUid', '==', uid));

  // Handle, profile (and the private lists under it), legacy record.
  out.handles = await deleteQuery(db, db.collection('usernames').where('uid', '==', uid));
  await db.recursiveDelete(db.doc(`profiles/${uid}`));
  await db.doc(`users/${uid}`).delete();

  // The sign-in goes last, so a run that stopped earlier can be retried.
  try { await auth.deleteUser(uid); } catch (e) { if (!(e && e.code === 'auth/user-not-found')) throw e; }
}

async function deleteUserData({ db, auth, uid, mode }) {
  if (!uid || typeof uid !== 'string') throw new Error('uid required');
  if (mode !== 'content' && mode !== 'account') throw new Error('mode must be content or account');
  const out = { mode };
  await deleteContent(db, uid, out);
  if (mode === 'content') {
    // The profile's own words, but not the handle or name.
    await db.doc(`profiles/${uid}`).update({ bio: FieldValue.delete(), favoriteArtists: FieldValue.delete(), updatedAt: Date.now() }).catch(() => {});
  } else {
    await deleteAccount(db, auth, uid, out);
  }
  return out;
}

module.exports = { deleteUserData };
