/**
 * My Saves, on the server. A person's saves live at profiles/{uid}/saves (private to them, written by the
 * app). Everything here keeps the rest in step with them:
 *
 *   - publicSaves: the saved drops and releases other people see on that profile. Built from the originals,
 *     never from the saver's copy, so nobody can put words in someone else's mouth. A drop saved from a
 *     private Corner carries no name, no date and no Corner: just the music. Takes never appear.
 *   - notices: the author of a saved drop or take gets "Someone saved your drop", never who. One notice
 *     per post, counting the different people who saved it; saving it again after unsaving doesn't count twice.
 *   - when a drop or take is deleted, it leaves everyone's saves (and the author's notice goes).
 *   - saveCredits: for a member of a private Corner looking at someone's profile, the names on drops saved
 *     from that Corner (the members could read the drop themselves anyway).
 *
 * Written against the Admin SDK (rules don't apply). Pure helpers are exported for the tests.
 */
const crypto = require('crypto');
const { FieldValue } = require('firebase-admin/firestore');

const TITLE_MAX = 300;
const LABEL_MAX = 120;
const CREDITS_MAX = 200;

const clip = (s, n) => (typeof s === 'string' ? s.slice(0, n) : '');

// "Waylon Jennings - Waymore Blues" style: the title as the drop shows it, with the artist in front when the
// drop carries one separately (an album from Corners' catalog keeps its artist in channel).
function dropTitle(post) {
  const meta = post.linkMeta || {};
  const title = clip(meta.title || post.link || 'A drop', TITLE_MAX);
  if (meta.source === 'corners' && meta.channel) return { title, artist: clip(meta.channel, 200) };
  return { title };
}

// The public copy of a save, or null when there should be none (a take, or the original is gone).
function publicCopy({ save, post, corner, release, authorName }) {
  if (save.kind === 'release') {
    if (!release) return null;
    return {
      kind: 'release',
      savedAt: save.savedAt,
      postedAt: typeof release.releaseDate === 'number' ? release.releaseDate : save.postedAt,
      releaseId: save.releaseId,
      title: clip(release.title, TITLE_MAX),
      artist: clip(release.artist, 200),
      ...(release.coverArtUrl ? { cover: clip(release.coverArtUrl, 1000) } : {}),
    };
  }
  if (save.kind !== 'drop' || !post || !corner) return null;
  const meta = post.linkMeta || {};
  const out = {
    kind: 'drop',
    savedAt: save.savedAt,
    ...dropTitle(post),
    ...(meta.thumbnail ? { cover: clip(meta.thumbnail, 1000) } : {}),
    ...(post.link ? { link: clip(post.link, 1000) } : {}),
    ...(meta.source === 'corners' && meta.albumId ? { albumId: clip(meta.albumId, 60) } : {}),
  };
  if (corner.isPublic === true) {
    out.from = clip(authorName || post.username || '', 40);
    out.fromUid = post.uid;
    out.postedAt = post.createdAt;
  } else {
    out.private = true;
  }
  return out;
}

// What the notice says about the post: the drop's title, or the start of the take.
function noticeLabel(kind, post) {
  if (kind === 'take') {
    const text = String(post.text || '').replace(/\s+/g, ' ').trim();
    return text.length > LABEL_MAX ? `${text.slice(0, LABEL_MAX - 1)}…` : text;
  }
  const { title, artist } = dropTitle(post);
  return clip(artist ? `${artist} - ${title}` : title, LABEL_MAX);
}

// The record that this person has saved this post before, so re-saving doesn't count twice. Keyed by a
// one-way hash: the log says nothing about who.
const logId = (saverUid, cornerId, postId) =>
  crypto.createHash('sha256').update(`${saverUid}|${cornerId}|${postId}`).digest('hex');
const noticeId = (cornerId, postId) => `saved_${cornerId}_${postId}`;

async function readName(db, uid) {
  const snap = await db.doc(`profiles/${uid}`).get();
  return snap.exists ? snap.data().username || '' : '';
}

/** A save was added: write its public copy and tell the author. */
async function onSaveCreated(db, uid, saveId, save) {
  if (!save || typeof save !== 'object') return { public: false, notice: false };
  let post = null, corner = null, release = null, authorName = '';
  if (save.kind === 'release') {
    const snap = save.releaseId ? await db.doc(`releases/${save.releaseId}`).get() : null;
    release = snap && snap.exists ? snap.data() : null;
  } else if (save.cornerId && save.postId) {
    const [p, c] = await Promise.all([
      db.doc(`corners/${save.cornerId}/posts/${save.postId}`).get(),
      db.doc(`corners/${save.cornerId}`).get(),
    ]);
    post = p.exists ? p.data() : null;
    corner = c.exists ? c.data() : null;
    if (post && post.uid) authorName = await readName(db, post.uid);
  }

  const copy = publicCopy({ save, post, corner, release, authorName });
  if (copy) await db.doc(`profiles/${uid}/publicSaves/${saveId}`).set(copy);

  let notice = false;
  const author = post && post.uid;
  if ((save.kind === 'drop' || save.kind === 'take') && author && author !== uid) {
    // Someone the author blocked doesn't reach them, even anonymously.
    const blocked = await db.doc(`profiles/${author}/blocked/${uid}`).get();
    if (!blocked.exists) {
      notice = await db.runTransaction(async tx => {
        const logRef = db.doc(`saveLog/${logId(uid, save.cornerId, save.postId)}`);
        if ((await tx.get(logRef)).exists) return false;
        tx.set(logRef, { at: Date.now() });
        tx.set(db.doc(`profiles/${author}/notices/${noticeId(save.cornerId, save.postId)}`), {
          kind: 'saved',
          what: save.kind,
          cornerId: save.cornerId,
          postId: save.postId,
          label: noticeLabel(save.kind, post),
          count: FieldValue.increment(1),
          updatedAt: Date.now(),
          seen: false,
        }, { merge: true });
        return true;
      });
    }
  }
  return { public: !!copy, notice };
}

/** A save was removed: its public copy goes too. */
async function onSaveDeleted(db, uid, saveId) {
  await db.doc(`profiles/${uid}/publicSaves/${saveId}`).delete();
}

/**
 * Removes every save of one post (and the public copies), plus the author's notice about it. Used when the
 * post is deleted. Returns how many saves went.
 */
async function removeSavesOfPost(db, cornerId, postId, authorUid) {
  const snap = await db.collectionGroup('saves').where('postId', '==', postId).get();
  let n = 0;
  const writer = db.bulkWriter();
  for (const d of snap.docs) {
    if (d.get('cornerId') !== cornerId) continue;
    const owner = d.ref.parent.parent;
    writer.delete(d.ref);
    if (owner) writer.delete(owner.collection('publicSaves').doc(d.id));
    n++;
  }
  if (authorUid) writer.delete(db.doc(`profiles/${authorUid}/notices/${noticeId(cornerId, postId)}`));
  await writer.close();
  return n;
}

/**
 * Removes everyone's saves of anything this person posted (and the public copies). Used when they delete
 * their content or account. Returns how many.
 */
async function removeSavesFrom(db, authorUid) {
  const snap = await db.collectionGroup('saves').where('fromUid', '==', authorUid).get();
  const writer = db.bulkWriter();
  for (const d of snap.docs) {
    const owner = d.ref.parent.parent;
    writer.delete(d.ref);
    if (owner) writer.delete(owner.collection('publicSaves').doc(d.id));
  }
  await writer.close();
  return snap.size;
}

/**
 * The names on someone's saved drops from private Corners, for a viewer who is a member of that Corner
 * (and the drop still exists). Returns { [saveId]: { from, fromUid, postedAt } }.
 */
async function saveCredits(db, viewerUid, ownerUid) {
  if (!viewerUid || !ownerUid || viewerUid === ownerUid) return {};
  const saves = await db.collection(`profiles/${ownerUid}/saves`).where('kind', '==', 'drop').limit(CREDITS_MAX).get();
  const corners = new Map();
  const cornerOf = async id => {
    if (!corners.has(id)) corners.set(id, db.doc(`corners/${id}`).get().then(s => (s.exists ? s.data() : null)));
    return corners.get(id);
  };
  const names = new Map();
  const nameOf = async uid => {
    if (!names.has(uid)) names.set(uid, readName(db, uid));
    return names.get(uid);
  };
  const out = {};
  await Promise.all(saves.docs.map(async d => {
    const save = d.data();
    if (!save.cornerId || !save.postId) return;
    const corner = await cornerOf(save.cornerId);
    // Public Corners already carry the name; others only for their members.
    if (!corner || corner.isPublic === true || !(corner.memberUids || []).includes(viewerUid)) return;
    const post = await db.doc(`corners/${save.cornerId}/posts/${save.postId}`).get();
    if (!post.exists) return;
    const p = post.data();
    out[d.id] = { from: (await nameOf(p.uid)) || p.username || '', fromUid: p.uid, postedAt: p.createdAt };
  }));
  return out;
}

module.exports = {
  onSaveCreated, onSaveDeleted, removeSavesOfPost, removeSavesFrom, saveCredits,
  publicCopy, noticeLabel, dropTitle, logId, noticeId,
};
