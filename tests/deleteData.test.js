// Run with: npm run test:delete   (needs the Firestore emulator, like the rules tests)
const { test, beforeEach } = require('node:test');
const assert = require('node:assert');
// The same copy of firebase-admin the function uses (the app's own is an older one).
const fnRequire = require('node:module').createRequire(require('node:path').join(__dirname, '../functions/package.json'));
const { initializeApp } = fnRequire('firebase-admin/app');
const { getFirestore } = fnRequire('firebase-admin/firestore');
const { deleteUserData } = require('../functions/deleteUserData');

process.env.FIRESTORE_EMULATOR_HOST = process.env.FIRESTORE_EMULATOR_HOST || '127.0.0.1:8080';
const db = getFirestore(initializeApp({ projectId: 'rules-test' }));

const PHONE = { A: '+15550000001', B: '+15550000002', C: '+15550000003' };
const fakeAuth = () => {
  const deleted = [];
  return { deleted, getUser: async uid => ({ uid, phoneNumber: PHONE[uid] }), deleteUser: async uid => { deleted.push(uid); } };
};
const exists = async path => (await db.doc(path).get()).exists;
const count = async path => (await db.collection(path).count().get()).data().count;

async function clearAll() {
  for (const c of await db.listCollections()) await db.recursiveDelete(c);
}

// A is the person deleting. B and C are bystanders whose data must survive.
async function seed() {
  for (const [uid, name] of [['A', 'aaa'], ['B', 'bbb'], ['C', 'ccc']]) {
    await db.doc(`users/${uid}`).set({ uid, phoneNumber: PHONE[uid], username: name });
    await db.doc(`profiles/${uid}`).set({ uid, username: name, displayName: name.toUpperCase(), bio: `bio of ${name}`, favoriteArtists: [{ id: '1', name: 'X' }], genres: ['rock'] });
    await db.doc(`usernames/${name}`).set({ uid });
    for (const sub of ['collection', 'suggestions']) await db.doc(`profiles/${uid}/${sub}/one`).set({ title: 't', artist: 'a' });
    await db.doc(`profiles/${uid}/taste/picks`).set({ picks: { x: 1 } });
    await db.doc(`profiles/${uid}/blocked/zzz`).set({ createdAt: 1 });
    await db.doc(`savedReleases/${uid}_r1`).set({ uid, releaseId: 'r1', savedAt: 1 });
    await db.doc(`catalog/alb1/reviews/${uid}`).set({ uid, username: name, text: 'review', createdAt: 1 });
  }
  // c1: A owns, with B and C. c2: A alone. c3: B owns, A is a member. c4: public, B owns, A has asked to join.
  await db.doc('corners/c1').set({ name: 'one', ownerUid: 'A', memberUids: ['A', 'B', 'C'], isPublic: false });
  await db.doc('corners/c2').set({ name: 'two', ownerUid: 'A', memberUids: ['A'], isPublic: false });
  await db.doc('corners/c3').set({ name: 'three', ownerUid: 'B', memberUids: ['B', 'A'], isPublic: false });
  await db.doc('corners/c4').set({ name: 'four', ownerUid: 'B', memberUids: ['B'], isPublic: true });
  await db.doc('corners/c4/joinRequests/A').set({ uid: 'A', username: 'aaa', createdAt: 1 });
  await db.doc('corners/c2/posts/p-a2').set({ uid: 'A', text: 'alone', reactions: {} });
  await db.doc('corners/c1/posts/p-a1').set({ uid: 'A', text: 'mine', reactions: { '❤️': ['B'] } });
  await db.doc('corners/c1/posts/p-b1').set({ uid: 'B', text: 'theirs', reactions: { '❤️': ['A', 'C'], '🔥': ['A'] } });
  await db.doc('corners/c3/posts/p-b3').set({ uid: 'B', text: 'theirs 3', reactions: { '❤️': ['A'] } });
  await db.doc('releases/r1').set({ title: 'R', commentCount: 3 });
  await db.doc('releases/r1/comments/ca').set({ uid: 'A', text: 'a says', reactions: {} });
  await db.doc('releases/r1/comments/cb').set({ uid: 'B', text: 'b says', reactions: { '🔥': ['A', 'C'] } });
  await db.doc('releases/r1/comments/cb2').set({ uid: 'A', text: 'a again', reactions: {} });
  await db.doc('invites/+15550000009_c1').set({ phone: '+15550000009', cornerId: 'c1', invitedByUid: 'A' });
  await db.doc('invites/+15550000001_c3').set({ phone: PHONE.A, cornerId: 'c3', invitedByUid: 'B' });
  await db.doc('invites/+15550000003_c3').set({ phone: PHONE.C, cornerId: 'c3', invitedByUid: 'B' });
  await db.doc('invites/+15550000008_c2').set({ phone: '+15550000008', cornerId: 'c2', invitedByUid: 'A' });
  // Recommendations: A suggested C in c3 (A's own); B suggested D in c1 (not A's); B suggested A in c4 (names A).
  await db.doc('corners/c3/recommendations/u_C').set({ byUid: 'A', byUsername: 'aaa', targetUid: 'C', targetUsername: 'ccc', createdAt: 1 });
  await db.doc('corners/c1/recommendations/u_D').set({ byUid: 'B', byUsername: 'bbb', targetUid: 'D', targetUsername: 'ddd', createdAt: 1 });
  await db.doc('corners/c4/recommendations/u_A').set({ byUid: 'B', byUsername: 'bbb', targetUid: 'A', targetUsername: 'aaa', createdAt: 1 });
  await db.doc('invites/A_c4').set({ inviteeUid: 'A', inviteeUsername: 'aaa', cornerId: 'c4', invitedByUid: 'B' });
  // B reported one of A's posts (the report quotes A's words).
  await db.doc('profiles/B/reports/post_c1_p-a1').set({ kind: 'post', parentId: 'c1', targetId: 'p-a1', authorUid: 'A', text: 'mine', reason: 'spam', createdAt: 1 });
  await db.doc('profiles/A/reports/post_c1_p-b1').set({ kind: 'post', parentId: 'c1', targetId: 'p-b1', authorUid: 'B', text: 'theirs', reason: 'spam', createdAt: 1 });
}

beforeEach(async () => { await clearAll(); await seed(); });

test('content mode removes what A made and keeps the account', async () => {
  const auth = fakeAuth();
  const out = await deleteUserData({ db, auth, uid: 'A', mode: 'content' });
  assert.strictEqual(out.posts, 2);
  assert.strictEqual(out.comments, 2);
  assert.strictEqual(out.reviews, 1);
  // A's things are gone
  assert.ok(!(await exists('corners/c1/posts/p-a1')) && !(await exists('corners/c2/posts/p-a2')));
  assert.ok(!(await exists('releases/r1/comments/ca')) && !(await exists('releases/r1/comments/cb2')));
  assert.ok(!(await exists('catalog/alb1/reviews/A')));
  assert.ok(!(await exists('savedReleases/A_r1')));
  assert.ok(!(await exists('corners/c3/recommendations/u_C')), "A's own recommendation is removed");
  assert.ok(await exists('corners/c1/recommendations/u_D'), "someone else's recommendation stays");
  assert.ok(await exists('corners/c4/recommendations/u_A'), 'a recommendation naming A is not A\'s content');
  assert.strictEqual(await count('profiles/A/collection'), 0);
  assert.strictEqual(await count('profiles/A/suggestions'), 0);
  assert.strictEqual(await count('profiles/A/taste'), 0);
  assert.ok(!(await exists('profiles/B/reports/post_c1_p-a1')), 'a report quoting A is removed');
  assert.strictEqual((await db.doc('releases/r1').get()).data().commentCount, 1);
  // reactions A left are gone, other people's reactions stay
  assert.deepStrictEqual((await db.doc('corners/c1/posts/p-b1').get()).data().reactions['❤️'], ['C']);
  assert.deepStrictEqual((await db.doc('corners/c1/posts/p-b1').get()).data().reactions['🔥'], []);
  assert.deepStrictEqual((await db.doc('releases/r1/comments/cb').get()).data().reactions['🔥'], ['C']);
  // the account, handle, memberships, invites and the private lists stay
  const p = (await db.doc('profiles/A').get()).data();
  assert.ok(p.username === 'aaa' && p.displayName === 'AAA' && !('bio' in p) && !('favoriteArtists' in p));
  assert.ok(await exists('usernames/aaa') && await exists('users/A'));
  assert.deepStrictEqual((await db.doc('corners/c1').get()).data().memberUids, ['A', 'B', 'C']);
  assert.ok(await exists('profiles/A/blocked/zzz') && await exists('invites/+15550000009_c1'));
  assert.deepStrictEqual(auth.deleted, []);
  // B and C are untouched
  assert.ok(await exists('corners/c1/posts/p-b1') && await exists('releases/r1/comments/cb') && await exists('catalog/alb1/reviews/B'));
  assert.strictEqual((await db.doc('profiles/B').get()).data().bio, 'bio of bbb');
  assert.strictEqual(await count('profiles/B/collection'), 1);
});

test('account mode removes everything and signs A out of existence', async () => {
  const auth = fakeAuth();
  const out = await deleteUserData({ db, auth, uid: 'A', mode: 'account' });
  assert.deepStrictEqual(auth.deleted, ['A']);
  assert.ok(!(await exists('profiles/A')) && !(await exists('users/A')) && !(await exists('usernames/aaa')));
  assert.strictEqual(await count('profiles/A/collection'), 0);
  assert.strictEqual(await count('profiles/A/blocked'), 0);
  assert.strictEqual(await count('profiles/A/reports'), 0);
  assert.ok(!(await exists('corners/c4/joinRequests/A')));
  assert.ok(!(await exists('corners/c4/recommendations/u_A')), 'recommendations naming A are removed');
  assert.ok(!(await exists('corners/c3/recommendations/u_C')), "A's own recommendation is removed");
  assert.ok(await exists('corners/c1/recommendations/u_D'), "someone else's recommendation stays");
  assert.ok(!(await exists('invites/A_c4')), 'invites addressed to A are removed');
  // invites A sent and invites to A's number are gone; others' invites stay
  assert.ok(!(await exists('invites/+15550000009_c1')) && !(await exists('invites/+15550000001_c3')));
  assert.ok(await exists('invites/+15550000003_c3'));
  // c1: A owned it, B is the longest-standing other member, so B owns it now and A is out
  const c1 = (await db.doc('corners/c1').get()).data();
  assert.deepStrictEqual(c1.memberUids, ['B', 'C']);
  assert.strictEqual(c1.ownerUid, 'B');
  // c2: A was alone, so it and its posts and invites are gone
  assert.ok(!(await exists('corners/c2')) && !(await exists('corners/c2/posts/p-a2')) && !(await exists('invites/+15550000008_c2')));
  // c3: B owns it; A just leaves
  const c3 = (await db.doc('corners/c3').get()).data();
  assert.deepStrictEqual(c3.memberUids, ['B']);
  assert.strictEqual(c3.ownerUid, 'B');
  assert.deepStrictEqual([out.cornersLeft, out.cornersPassedOn, out.cornersDeleted], [2, 1, 1]);
  // A's posts and comments and reviews are gone, B's stay
  assert.ok(!(await exists('corners/c1/posts/p-a1')) && await exists('corners/c1/posts/p-b1') && await exists('corners/c3/posts/p-b3'));
  assert.ok(!(await exists('releases/r1/comments/ca')) && await exists('releases/r1/comments/cb'));
  assert.ok(await exists('profiles/B') && await exists('usernames/bbb') && await exists('profiles/C'));
  assert.strictEqual(await count('profiles/C/collection'), 1);
});

test('running it twice is harmless (a retry after a partial failure)', async () => {
  const auth = fakeAuth();
  await deleteUserData({ db, auth, uid: 'A', mode: 'account' });
  const again = await deleteUserData({ db, auth: { getUser: async () => { const e = new Error('gone'); e.code = 'auth/user-not-found'; throw e; }, deleteUser: async () => { const e = new Error('gone'); e.code = 'auth/user-not-found'; throw e; } }, uid: 'A', mode: 'account' });
  assert.strictEqual(again.posts, 0);
  assert.ok(await exists('profiles/B'));
});

test('a stranger with the same handle text is not touched, and bad input is refused', async () => {
  await assert.rejects(() => deleteUserData({ db, auth: fakeAuth(), uid: 'A', mode: 'everything' }));
  await assert.rejects(() => deleteUserData({ db, auth: fakeAuth(), uid: '', mode: 'content' }));
  assert.ok(await exists('corners/c1/posts/p-a1'));
});
