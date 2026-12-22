// Run with: npm run test:saves   (needs the Firestore emulator, like the delete tests)
const { test, beforeEach } = require('node:test');
const assert = require('node:assert');
// The same copy of firebase-admin the functions use (the app's own is an older one).
const fnRequire = require('node:module').createRequire(require('node:path').join(__dirname, '../functions/package.json'));
const { initializeApp } = fnRequire('firebase-admin/app');
const { getFirestore } = fnRequire('firebase-admin/firestore');
const saves = require('../functions/saves');
const { deleteUserData } = require('../functions/deleteUserData');

process.env.FIRESTORE_EMULATOR_HOST = process.env.FIRESTORE_EMULATOR_HOST || '127.0.0.1:8080';
const db = getFirestore(initializeApp({ projectId: 'rules-test' }, 'saves-test'));

const get = async path => { const s = await db.doc(path).get(); return s.exists ? s.data() : null; };

async function clearAll() {
  for (const c of await db.listCollections()) await db.recursiveDelete(c);
}

// Corner 'priv' (private): A, B, C. Corner 'pub' (public): B. D is in neither.
// B dropped p1 in priv and p2 in pub, and wrote the take t1 in priv.
beforeEach(async () => {
  await clearAll();
  for (const [uid, name] of [['A', 'aaa'], ['B', 'twangilicious'], ['C', 'ccc'], ['D', 'ddd']]) {
    await db.doc(`profiles/${uid}`).set({ uid, username: name, genres: [] });
  }
  await db.doc('corners/priv').set({ name: 'Private', ownerUid: 'B', memberUids: ['A', 'B', 'C'], isPublic: false });
  await db.doc('corners/pub').set({ name: 'Public', ownerUid: 'B', memberUids: ['B'], isPublic: true });
  const meta = { title: 'Waylon Jennings - Waymore Blues', source: 'apple', url: 'https://x.test/w', thumbnail: 'https://x.test/w.jpg' };
  await db.doc('corners/priv/posts/p1').set({ uid: 'B', username: 'oldname', text: 'yes', link: 'https://x.test/w', linkMeta: meta, createdAt: 100 });
  await db.doc('corners/pub/posts/p2').set({ uid: 'B', username: 'oldname', text: 'yes', link: 'https://x.test/w', linkMeta: meta, createdAt: 200 });
  await db.doc('corners/priv/posts/t1').set({ uid: 'B', username: 'oldname', kind: 'text', text: "Didn't think I'd like this...but I was wrong.", createdAt: 300 });
  await db.doc('releases/r1').set({ title: 'Ow', artist: 'Sylvan Esso', coverArtUrl: 'https://x.test/ow.jpg', releaseDate: 1789000000000 });
});

const dropSave = (cornerId, postId, extra = {}) => ({ kind: 'drop', savedAt: 5, postedAt: 0, from: 'whoever', fromUid: 'B', cornerId, postId, title: 'made up', link: '', ...extra });
async function addSave(uid, id, data) {
  await db.doc(`profiles/${uid}/saves/${id}`).set(data);
  return saves.onSaveCreated(db, uid, id, data);
}

test("a drop from a public corner goes on the saver's profile with its author; from a private one, only the music", async () => {
  await addSave('D', 'p_pub_p2', dropSave('pub', 'p2'));
  const pub = await get('profiles/D/publicSaves/p_pub_p2');
  assert.equal(pub.title, 'Waylon Jennings - Waymore Blues');     // from the original, not the saver's copy
  assert.equal(pub.from, 'twangilicious');                         // the author's current handle
  assert.equal(pub.fromUid, 'B');
  assert.equal(pub.postedAt, 200);
  assert.equal(pub.cover, 'https://x.test/w.jpg');

  await addSave('A', 'p_priv_p1', dropSave('priv', 'p1'));
  const priv = await get('profiles/A/publicSaves/p_priv_p1');
  assert.equal(priv.private, true);
  assert.equal(priv.title, 'Waylon Jennings - Waymore Blues');
  for (const k of ['from', 'fromUid', 'postedAt', 'cornerId', 'postId']) assert.equal(priv[k], undefined, k);
});

test('takes never go on a profile; releases do, from the release itself', async () => {
  const take = { kind: 'take', savedAt: 5, postedAt: 300, from: 'x', fromUid: 'B', cornerId: 'priv', postId: 't1', text: "Didn't think I'd like this...but I was wrong." };
  await addSave('A', 'p_priv_t1', take);
  assert.equal(await get('profiles/A/publicSaves/p_priv_t1'), null);

  await addSave('A', 'r_r1', { kind: 'release', savedAt: 5, postedAt: 1, from: 'New Releases', releaseId: 'r1', title: 'fake' });
  const rel = await get('profiles/A/publicSaves/r_r1');
  assert.equal(rel.title, 'Ow');
  assert.equal(rel.artist, 'Sylvan Esso');
  assert.equal(rel.postedAt, 1789000000000);

  await saves.onSaveDeleted(db, 'A', 'r_r1');
  assert.equal(await get('profiles/A/publicSaves/r_r1'), null);
});

test('the author is told someone saved it, never who, and the same person saving again does not count twice', async () => {
  const first = await addSave('A', 'p_priv_p1', dropSave('priv', 'p1'));
  assert.equal(first.notice, true);
  let n = await get('profiles/B/notices/saved_priv_p1');
  assert.equal(n.count, 1);
  assert.equal(n.what, 'drop');
  assert.equal(n.label, 'Waylon Jennings - Waymore Blues');
  assert.equal(n.seen, false);
  assert.ok(!JSON.stringify(n).includes('"A"'), 'the notice must not name the saver');

  // A unsaves and saves again: still one.
  await db.doc('profiles/A/saves/p_priv_p1').delete();
  const again = await addSave('A', 'p_priv_p1', dropSave('priv', 'p1'));
  assert.equal(again.notice, false);
  assert.equal((await get('profiles/B/notices/saved_priv_p1')).count, 1);

  // C saves it too: two people.
  await addSave('C', 'p_priv_p1', dropSave('priv', 'p1'));
  assert.equal((await get('profiles/B/notices/saved_priv_p1')).count, 2);

  // A take's notice quotes the start of it.
  await addSave('A', 'p_priv_t1', { kind: 'take', savedAt: 5, postedAt: 300, from: 'x', fromUid: 'B', cornerId: 'priv', postId: 't1', text: 'x' });
  const t = await get('profiles/B/notices/saved_priv_t1');
  assert.equal(t.what, 'take');
  assert.equal(t.label, "Didn't think I'd like this...but I was wrong.");
});

test("someone the author blocked doesn't reach them", async () => {
  await db.doc('profiles/B/blocked/C').set({ createdAt: 1 });
  const r = await addSave('C', 'p_priv_p1', dropSave('priv', 'p1'));
  assert.equal(r.notice, false);
  assert.equal(await get('profiles/B/notices/saved_priv_p1'), null);
});

test("a deleted post leaves everyone's saves, and its notice goes", async () => {
  await addSave('A', 'p_priv_p1', dropSave('priv', 'p1'));
  await addSave('C', 'p_priv_p1', dropSave('priv', 'p1'));
  await addSave('D', 'p_pub_p2', dropSave('pub', 'p2'));
  await db.doc('corners/priv/posts/p1').delete();
  const n = await saves.removeSavesOfPost(db, 'priv', 'p1', 'B');
  assert.equal(n, 2);
  for (const u of ['A', 'C']) {
    assert.equal(await get(`profiles/${u}/saves/p_priv_p1`), null);
    assert.equal(await get(`profiles/${u}/publicSaves/p_priv_p1`), null);
  }
  assert.equal(await get('profiles/B/notices/saved_priv_p1'), null);
  assert.ok(await get('profiles/D/saves/p_pub_p2'), 'other posts stay saved');
});

test("names on private-corner drops go only to that corner's members", async () => {
  await addSave('A', 'p_priv_p1', dropSave('priv', 'p1'));
  await addSave('A', 'p_pub_p2', dropSave('pub', 'p2'));
  const forC = await saves.saveCredits(db, 'C', 'A');            // C is in priv
  assert.deepEqual(Object.keys(forC), ['p_priv_p1']);
  assert.equal(forC.p_priv_p1.from, 'twangilicious');
  assert.equal(forC.p_priv_p1.postedAt, 100);
  assert.deepEqual(await saves.saveCredits(db, 'D', 'A'), {});   // D isn't
  // After C leaves the corner, C no longer gets the name.
  await db.doc('corners/priv').update({ memberUids: ['A', 'B'] });
  assert.deepEqual(await saves.saveCredits(db, 'C', 'A'), {});
});

test("deleting someone's content removes their saves, their notices, and everyone's saves of their posts", async () => {
  await addSave('A', 'p_priv_p1', dropSave('priv', 'p1'));       // A saved B's drop
  await addSave('A', 'r_r1', { kind: 'release', savedAt: 5, postedAt: 1, from: 'New Releases', releaseId: 'r1', title: 'Ow' });
  await addSave('B', 'r_r1', { kind: 'release', savedAt: 5, postedAt: 1, from: 'New Releases', releaseId: 'r1', title: 'Ow' });
  const auth = { getUser: async uid => ({ uid }), deleteUser: async () => {} };
  await deleteUserData({ db, auth, uid: 'B', mode: 'content' });
  // A's save of B's drop is gone, public copy too; A's release save stays.
  assert.equal(await get('profiles/A/saves/p_priv_p1'), null);
  assert.equal(await get('profiles/A/publicSaves/p_priv_p1'), null);
  assert.ok(await get('profiles/A/saves/r_r1'));
  // B's own saves, public copies and notices are gone.
  assert.equal(await get('profiles/B/saves/r_r1'), null);
  assert.equal(await get('profiles/B/publicSaves/r_r1'), null);
  assert.equal(await get('profiles/B/notices/saved_priv_p1'), null);
});
