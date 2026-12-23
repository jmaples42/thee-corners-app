// Run with: npm run test:rules   (needs Java; starts the Firestore emulator)
const { test, before, after, beforeEach } = require('node:test');
const fs = require('fs');
const path = require('path');
const {
  initializeTestEnvironment, assertSucceeds, assertFails,
} = require('@firebase/rules-unit-testing');
const {
  doc, setDoc, getDoc, getDocs, updateDoc, deleteDoc, writeBatch, collection, query, where, orderBy, arrayUnion,
} = require('firebase/firestore');

const A = { uid: 'alice', phone: '+15550000001' };
const B = { uid: 'bob', phone: '+15550000002' };
const C = { uid: 'carol', phone: '+15550000003' };
const CORNER = 'corner1';
let env;

const as = (u) => env.authenticatedContext(u.uid, { phone_number: u.phone }).firestore();
const inviteId = (phone, cornerId = CORNER) => `${phone}_${cornerId}`;
const invite = (phone, extra = {}) => ({
  cornerId: CORNER, cornerName: 'Test Corner', phone,
  invitedByUid: A.uid, invitedByUsername: 'alice', createdAt: 1, ...extra,
});

before(async () => {
  env = await initializeTestEnvironment({
    projectId: 'rules-test',
    firestore: { rules: fs.readFileSync(path.join(__dirname, '../firestore.rules'), 'utf8') },
  });
});
after(() => env.cleanup());

// Alice owns CORNER (alone); Alice has invited Bob.
beforeEach(async () => {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await setDoc(doc(db, 'corners', CORNER), {
      name: 'Test Corner', ownerUid: A.uid, isPublic: false, memberUids: [A.uid], lastActivityAt: 1,
    });
    await setDoc(doc(db, 'invites', inviteId(B.phone)), invite(B.phone));
  });
});

test('creator can create a corner alone, but not with other members pre-added', async () => {
  const mk = (extra) => ({ name: 'x', ownerUid: C.uid, isPublic: false, memberUids: [C.uid], ...extra });
  await assertSucceeds(setDoc(doc(as(C), 'corners', 'new1'), mk()));
  await assertSucceeds(setDoc(doc(as(C), 'corners', 'new1b'), mk({ isPublic: true })));
  await assertFails(setDoc(doc(as(C), 'corners', 'new2'), mk({ memberUids: [C.uid, A.uid] })));
  await assertFails(setDoc(doc(as(C), 'corners', 'new3'), mk({ ownerUid: A.uid })));   // not your corner to name
  await assertFails(setDoc(doc(as(C), 'corners', 'new4'), mk({ isPublic: 'yes' })));   // must be a boolean
  await assertFails(setDoc(doc(as(C), 'corners', 'new5'), mk({ name: '' })));
});

test('only the owner can invite by phone; other members and strangers cannot', async () => {
  await assertSucceeds(setDoc(doc(as(A), 'invites', inviteId(C.phone)), invite(C.phone)));
  await assertFails(setDoc(doc(as(C), 'invites', inviteId(C.phone)), invite(C.phone, { invitedByUid: C.uid })));
  // A plain member (not the owner) can't add people.
  await env.withSecurityRulesDisabled(async (ctx) => {
    await updateDoc(doc(ctx.firestore(), 'corners', CORNER), { memberUids: [A.uid, B.uid] });
  });
  await assertFails(setDoc(doc(as(B), 'invites', inviteId(C.phone)), invite(C.phone, { invitedByUid: B.uid, invitedByUsername: 'bob' })));
});

test('invites must be well formed', async () => {
  const db = as(A);
  await assertFails(setDoc(doc(db, 'invites', 'wrong-id'), invite(C.phone)));                      // id mismatch
  await assertFails(setDoc(doc(db, 'invites', inviteId('555')), invite('555')));                   // not E.164
  await assertFails(setDoc(doc(db, 'invites', inviteId(C.phone)), invite(C.phone, { invitedByUid: B.uid }))); // forged inviter
  await assertFails(setDoc(doc(db, 'invites', inviteId(C.phone)), invite(C.phone, { extra: 1 })));// extra field
});

test('the invitee sees their own invites, and nobody else does', async () => {
  const mine = await assertSucceeds(getDocs(query(collection(as(B), 'invites'), where('phone', '==', B.phone))));
  if (mine.size !== 1) throw new Error(`expected 1 invite, got ${mine.size}`);
  await assertFails(getDocs(query(collection(as(C), 'invites'), where('phone', '==', B.phone))));
  await assertFails(getDoc(doc(as(C), 'invites', inviteId(B.phone))));
  await assertSucceeds(getDoc(doc(as(A), 'invites', inviteId(B.phone)))); // inviter can see it
});

test('accepting: invitee adds exactly themselves and deletes the invite', async () => {
  const db = as(B);
  const batch = writeBatch(db);
  batch.update(doc(db, 'corners', CORNER), { memberUids: arrayUnion(B.uid) });
  batch.delete(doc(db, 'invites', inviteId(B.phone)));
  await assertSucceeds(batch.commit());
});

test('no invite, no joining', async () => {
  await assertFails(updateDoc(doc(as(C), 'corners', CORNER), { memberUids: arrayUnion(C.uid) }));
});

test("an invitee cannot add someone else, or add themselves plus others", async () => {
  await assertFails(updateDoc(doc(as(B), 'corners', CORNER), { memberUids: arrayUnion(C.uid) }));
  await assertFails(updateDoc(doc(as(B), 'corners', CORNER), { memberUids: arrayUnion(B.uid, C.uid) }));
  await assertFails(updateDoc(doc(as(B), 'corners', CORNER), { memberUids: [B.uid] })); // replaces members
});

test('an invitee cannot change anything but membership', async () => {
  await assertFails(updateDoc(doc(as(B), 'corners', CORNER), { memberUids: arrayUnion(B.uid), name: 'hijacked' }));
});

test('an invite for another number does not let you in', async () => {
  await assertFails(updateDoc(doc(as(C), 'corners', CORNER), { memberUids: arrayUnion(C.uid) }));
});

const crowd = (n) => [A.uid, ...Array.from({ length: n - 1 }, (_, i) => `u${i + 2}`)];

test('a private corner holds 20: the 20th can join, the 21st cannot', async () => {
  await env.withSecurityRulesDisabled(async (ctx) => {
    await updateDoc(doc(ctx.firestore(), 'corners', CORNER), { memberUids: crowd(19) });
  });
  await assertSucceeds(updateDoc(doc(as(B), 'corners', CORNER), { memberUids: arrayUnion(B.uid) }));
  await env.withSecurityRulesDisabled(async (ctx) => {
    await updateDoc(doc(ctx.firestore(), 'corners', CORNER), { memberUids: crowd(20) });
    await setDoc(doc(ctx.firestore(), 'invites', inviteId(C.phone)), invite(C.phone));
  });
  await assertFails(updateDoc(doc(as(C), 'corners', CORNER), { memberUids: arrayUnion(C.uid) }));
});

test('a public corner has no member limit', async () => {
  await env.withSecurityRulesDisabled(async (ctx) => {
    await updateDoc(doc(ctx.firestore(), 'corners', CORNER), { isPublic: true, memberUids: crowd(40) });
  });
  await assertSucceeds(updateDoc(doc(as(B), 'corners', CORNER), { memberUids: arrayUnion(B.uid) }));
});

test('members cannot add people directly (consent), but can still bump activity', async () => {
  await assertFails(updateDoc(doc(as(A), 'corners', CORNER), { memberUids: arrayUnion(C.uid) }));
  await assertSucceeds(updateDoc(doc(as(A), 'corners', CORNER), { lastActivityAt: 2 }));
});

test('decline: invitee or inviter can delete the invite; a stranger cannot', async () => {
  await assertFails(deleteDoc(doc(as(C), 'invites', inviteId(B.phone))));
  await assertSucceeds(deleteDoc(doc(as(B), 'invites', inviteId(B.phone))));
});

test('inviter can cancel an invite', async () => {
  await assertSucceeds(deleteDoc(doc(as(A), 'invites', inviteId(B.phone))));
});

test('a private corner can be read by its members only', async () => {
  await assertSucceeds(getDoc(doc(as(A), 'corners', CORNER)));
  await assertFails(getDoc(doc(as(C), 'corners', CORNER)));
});

test('@mentions: a message or drop can tag corner members, nobody else, at most five', async () => {
  await env.withSecurityRulesDisabled(async (ctx) => {
    await updateDoc(doc(ctx.firestore(), 'corners', CORNER), { memberUids: [A.uid, B.uid] });
  });
  const posts = (u) => collection(as(u), 'corners', CORNER, 'posts');
  const base = (extra = {}) => ({ cornerId: CORNER, uid: A.uid, username: 'alice', text: 'hey @bob', kind: 'text', reactions: {}, createdAt: 1, ...extra });
  const add = (u, data) => setDoc(doc(posts(u)), data);
  // Tagging a member, tagging no one, and a drop that tags a member all work.
  await assertSucceeds(add(A, base({ mentions: [B.uid] })));
  await assertSucceeds(add(A, base()));
  await assertSucceeds(add(A, { ...base({ mentions: [B.uid], link: 'https://x.test', linkMeta: { title: 't', source: 'other', url: 'https://x.test' } }), kind: 'drop' }));
  // Someone outside the corner can't be tagged (that would be a way to ping strangers).
  await assertFails(add(A, base({ mentions: [C.uid] })));
  await assertFails(add(A, base({ mentions: [B.uid, C.uid] })));
  // Not a list, or too many.
  await assertFails(add(A, base({ mentions: B.uid })));
  await assertFails(add(A, base({ mentions: [A.uid, B.uid, A.uid, B.uid, A.uid, B.uid] })));
  // Tags can't be added to a message afterwards (only reactions change).
  const ref = doc(posts(A));
  await assertSucceeds(setDoc(ref, base()));
  await assertFails(updateDoc(ref, { mentions: [B.uid] }));
});

test('replies: a message can answer another message in the same corner, and nothing else', async () => {
  await env.withSecurityRulesDisabled(async (ctx) => {
    await updateDoc(doc(ctx.firestore(), 'corners', CORNER), { memberUids: [A.uid, B.uid] });
    await setDoc(doc(ctx.firestore(), 'corners', CORNER, 'posts', 'orig'), { cornerId: CORNER, uid: A.uid, username: 'alice', text: 'listen to this', kind: 'text', reactions: {}, createdAt: 1 });
    await setDoc(doc(ctx.firestore(), 'corners', 'other'), { name: 'Other', ownerUid: A.uid, memberUids: [A.uid], lastActivityAt: 1 });
    await setDoc(doc(ctx.firestore(), 'corners', 'other', 'posts', 'elsewhere'), { cornerId: 'other', uid: A.uid, username: 'alice', text: 'x', kind: 'text', reactions: {}, createdAt: 1 });
  });
  const posts = (u) => collection(as(u), 'corners', CORNER, 'posts');
  const reply = (extra) => ({ cornerId: CORNER, uid: B.uid, username: 'bob', text: 'love it', kind: 'text', reactions: {}, createdAt: 2, ...extra });
  await assertSucceeds(setDoc(doc(posts(B)), reply({ replyToId: 'orig' })));
  await assertSucceeds(setDoc(doc(posts(B)), reply({})));
  // A message that isn't there, one from another corner, and things that aren't ids.
  await assertFails(setDoc(doc(posts(B)), reply({ replyToId: 'nope' })));
  await assertFails(setDoc(doc(posts(B)), reply({ replyToId: 'elsewhere' })));
  await assertFails(setDoc(doc(posts(B)), reply({ replyToId: 7 })));
  await assertFails(setDoc(doc(posts(B)), reply({ replyToId: '' })));
  await assertFails(setDoc(doc(posts(B)), reply({ replyToId: 'x'.repeat(41) })));
  // Still member-only, and a reply can't be added to a message afterwards.
  await assertFails(setDoc(doc(posts(C)), { ...reply({ replyToId: 'orig' }), uid: C.uid }));
  const ref = doc(posts(B));
  await assertSucceeds(setDoc(ref, reply({})));
  await assertFails(updateDoc(ref, { replyToId: 'orig' }));
});

// ── Public corners, join requests, owner controls ─────────────────────────────

const makePublic = (members = [A.uid]) => env.withSecurityRulesDisabled(async (ctx) => {
  const f = ctx.firestore();
  await updateDoc(doc(f, 'corners', CORNER), { isPublic: true, memberUids: members });
  await setDoc(doc(f, 'corners', CORNER, 'posts', 'p1'), { cornerId: CORNER, uid: A.uid, username: 'alice', text: 'hi', kind: 'text', reactions: {}, createdAt: 1 });
});

test('public corners: anyone signed in can read the thread, only members can write to it', async () => {
  await makePublic();
  await assertSucceeds(getDoc(doc(as(C), 'corners', CORNER)));
  await assertSucceeds(getDoc(doc(as(C), 'corners', CORNER, 'posts', 'p1')));
  await assertSucceeds(getDocs(collection(as(C), 'corners', CORNER, 'posts')));
  const msg = { cornerId: CORNER, uid: C.uid, username: 'carol', text: 'hello', kind: 'text', reactions: {}, createdAt: 2 };
  await assertFails(setDoc(doc(collection(as(C), 'corners', CORNER, 'posts')), msg));
  await assertFails(updateDoc(doc(as(C), 'corners', CORNER, 'posts', 'p1'), { reactions: { '🔥': [C.uid] } }));
  // Signed-out visitors see nothing.
  await assertFails(getDoc(doc(env.unauthenticatedContext().firestore(), 'corners', CORNER)));
});

test('a private corner (or an old one with no isPublic field) stays hidden from outsiders', async () => {
  await env.withSecurityRulesDisabled(async (ctx) => {
    await setDoc(doc(ctx.firestore(), 'corners', 'legacy'), { name: 'Old', ownerUid: A.uid, memberUids: [A.uid], lastActivityAt: 1 });
    await setDoc(doc(ctx.firestore(), 'corners', 'legacy', 'posts', 'p'), { cornerId: 'legacy', uid: A.uid, text: 'x', kind: 'text', reactions: {}, createdAt: 1 });
  });
  await assertFails(getDoc(doc(as(C), 'corners', 'legacy')));
  await assertFails(getDoc(doc(as(C), 'corners', 'legacy', 'posts', 'p')));
  await assertSucceeds(getDoc(doc(as(A), 'corners', 'legacy')));
});

test('listing: public corners by activity, and my own corners, both work', async () => {
  await makePublic();
  const pub = await assertSucceeds(getDocs(query(collection(as(C), 'corners'), where('isPublic', '==', true), orderBy('lastActivityAt', 'desc'))));
  if (pub.size !== 1) throw new Error(`expected 1 public corner, got ${pub.size}`);
  await assertSucceeds(getDocs(query(collection(as(A), 'corners'), where('memberUids', 'array-contains', A.uid), orderBy('lastActivityAt', 'desc'))));
  // Browsing every corner without the public filter is not allowed.
  await assertFails(getDocs(collection(as(C), 'corners')));
});

test('members can bump activity but not rename, re-own or flip visibility', async () => {
  await assertSucceeds(updateDoc(doc(as(A), 'corners', CORNER), { lastActivityAt: 5 }));
  await assertFails(updateDoc(doc(as(A), 'corners', CORNER), { name: 'x' }));
  await assertFails(updateDoc(doc(as(A), 'corners', CORNER), { ownerUid: B.uid }));
  await env.withSecurityRulesDisabled(async (ctx) => {
    await updateDoc(doc(ctx.firestore(), 'corners', CORNER), { memberUids: [A.uid, B.uid] });
  });
  await assertFails(updateDoc(doc(as(B), 'corners', CORNER), { isPublic: true }));
  await assertFails(updateDoc(doc(as(B), 'corners', CORNER), { ownerUid: B.uid }));
});

test('visibility is fixed at creation: not even the owner can switch a corner public or private', async () => {
  await assertFails(updateDoc(doc(as(A), 'corners', CORNER), { isPublic: true }));
  await makePublic();
  await assertFails(updateDoc(doc(as(A), 'corners', CORNER), { isPublic: false }));
  await assertFails(updateDoc(doc(as(A), 'corners', CORNER), { isPublic: true, name: 'x' }));
});

test('join requests: anyone can ask to join a public corner as themselves, not a private one', async () => {
  const req = (u) => ({ uid: u.uid, username: u.uid, createdAt: 1 });
  await assertFails(setDoc(doc(as(C), 'corners', CORNER, 'joinRequests', C.uid), req(C)));      // private
  await makePublic();
  await assertSucceeds(setDoc(doc(as(C), 'corners', CORNER, 'joinRequests', C.uid), req(C)));
  await assertFails(setDoc(doc(as(C), 'corners', CORNER, 'joinRequests', B.uid), req(B)));      // as someone else
  await assertFails(setDoc(doc(as(C), 'corners', CORNER, 'joinRequests', C.uid), { ...req(C), uid: B.uid }));
  await assertFails(setDoc(doc(as(B), 'corners', CORNER, 'joinRequests', B.uid), { ...req(B), extra: 1 }));
  await assertFails(setDoc(doc(as(A), 'corners', CORNER, 'joinRequests', A.uid), req(A)));      // already a member
});

test('join requests: the owner and the requester can see them, nobody else', async () => {
  await makePublic([A.uid, B.uid]);
  await env.withSecurityRulesDisabled(async (ctx) => {
    await setDoc(doc(ctx.firestore(), 'corners', CORNER, 'joinRequests', C.uid), { uid: C.uid, username: 'carol', createdAt: 1 });
  });
  await assertSucceeds(getDocs(collection(as(A), 'corners', CORNER, 'joinRequests')));
  await assertSucceeds(getDoc(doc(as(C), 'corners', CORNER, 'joinRequests', C.uid)));
  await assertFails(getDocs(collection(as(B), 'corners', CORNER, 'joinRequests')));           // member, not owner
  await assertFails(getDoc(doc(as(B), 'corners', CORNER, 'joinRequests', C.uid)));
});

test('approving: the owner adds exactly the person who asked, and clears the request', async () => {
  await makePublic();
  await env.withSecurityRulesDisabled(async (ctx) => {
    await setDoc(doc(ctx.firestore(), 'corners', CORNER, 'joinRequests', C.uid), { uid: C.uid, username: 'carol', createdAt: 1 });
  });
  // Nobody who hasn't asked, two at once, or by anyone but the owner.
  await assertFails(updateDoc(doc(as(A), 'corners', CORNER), { memberUids: arrayUnion(B.uid) }));
  await assertFails(updateDoc(doc(as(A), 'corners', CORNER), { memberUids: arrayUnion(C.uid, B.uid) }));
  await assertFails(updateDoc(doc(as(C), 'corners', CORNER), { memberUids: arrayUnion(C.uid) }));
  const db = as(A);
  const batch = writeBatch(db);
  batch.update(doc(db, 'corners', CORNER), { memberUids: arrayUnion(C.uid) });
  batch.delete(doc(db, 'corners', CORNER, 'joinRequests', C.uid));
  await assertSucceeds(batch.commit());
  // Now a member, so they can post.
  await assertSucceeds(setDoc(doc(collection(as(C), 'corners', CORNER, 'posts')), { cornerId: CORNER, uid: C.uid, username: 'carol', text: 'hi all', kind: 'text', reactions: {}, createdAt: 3 }));
});

test('approving: a plain member cannot approve, and a private corner still stops at 20', async () => {
  await makePublic([A.uid, B.uid]);
  await env.withSecurityRulesDisabled(async (ctx) => {
    await setDoc(doc(ctx.firestore(), 'corners', CORNER, 'joinRequests', C.uid), { uid: C.uid, username: 'carol', createdAt: 1 });
  });
  await assertFails(updateDoc(doc(as(B), 'corners', CORNER), { memberUids: arrayUnion(C.uid) }));
  await env.withSecurityRulesDisabled(async (ctx) => {
    await updateDoc(doc(ctx.firestore(), 'corners', CORNER), { isPublic: false, memberUids: crowd(20) });
  });
  await assertFails(updateDoc(doc(as(A), 'corners', CORNER), { memberUids: arrayUnion(C.uid) }));
});

test('join requests can be cancelled by the requester or declined by the owner, not by others', async () => {
  await makePublic([A.uid, B.uid]);
  await env.withSecurityRulesDisabled(async (ctx) => {
    await setDoc(doc(ctx.firestore(), 'corners', CORNER, 'joinRequests', C.uid), { uid: C.uid, username: 'carol', createdAt: 1 });
  });
  await assertFails(deleteDoc(doc(as(B), 'corners', CORNER, 'joinRequests', C.uid)));
  await assertSucceeds(deleteDoc(doc(as(C), 'corners', CORNER, 'joinRequests', C.uid)));
  await env.withSecurityRulesDisabled(async (ctx) => {
    await setDoc(doc(ctx.firestore(), 'corners', CORNER, 'joinRequests', C.uid), { uid: C.uid, username: 'carol', createdAt: 1 });
  });
  await assertSucceeds(deleteDoc(doc(as(A), 'corners', CORNER, 'joinRequests', C.uid)));
});

test('reports: someone reading a public corner can report a message in it', async () => {
  await makePublic();
  const rep = { kind: 'post', parentId: CORNER, targetId: 'p1', authorUid: A.uid, text: 'hi', reason: 'spam', createdAt: 1 };
  await assertSucceeds(setDoc(doc(as(C), 'profiles', C.uid, 'reports', `post_${CORNER}_p1`), rep));
});

test('catalog bundle: any signed-in person can read it, nobody can write it', async () => {
  await env.withSecurityRulesDisabled(async (ctx) => {
    await setDoc(doc(ctx.firestore(), 'catalogBundle', 'meta'), { version: 'abc', chunks: 1, count: 1 });
  });
  await assertSucceeds(getDoc(doc(as(C), 'catalogBundle', 'meta')));
  await assertFails(getDoc(doc(env.unauthenticatedContext().firestore(), 'catalogBundle', 'meta')));
  await assertFails(setDoc(doc(as(A), 'catalogBundle', 'meta'), { version: 'x', chunks: 1, count: 1 }));
  await assertFails(setDoc(doc(as(A), 'catalogBundle', 'c0'), { i: 0, json: '[]' }));
});

test('artists: any signed-in person can read them, nobody can write them', async () => {
  await env.withSecurityRulesDisabled(async (ctx) => {
    await setDoc(doc(ctx.firestore(), 'artists', 'sp1'), { name: 'Someone', rank: 1 });
  });
  await assertSucceeds(getDoc(doc(as(C), 'artists', 'sp1')));
  await assertFails(getDoc(doc(env.unauthenticatedContext().firestore(), 'artists', 'sp1')));
  await assertFails(setDoc(doc(as(A), 'artists', 'sp1'), { name: 'Changed', rank: 1 }));
  await assertFails(setDoc(doc(as(A), 'artists', 'sp2'), { name: 'New', rank: 2 }));
});

test('users/{uid} holds a phone number: only its owner can read or write it', async () => {
  await env.withSecurityRulesDisabled(async (ctx) => {
    await setDoc(doc(ctx.firestore(), 'users', A.uid), { uid: A.uid, phoneNumber: A.phone, username: 'alice' });
  });
  await assertSucceeds(getDoc(doc(as(A), 'users', A.uid)));
  await assertSucceeds(setDoc(doc(as(A), 'users', A.uid), { uid: A.uid, phoneNumber: A.phone, username: 'alice2' }));
  await assertFails(getDoc(doc(as(B), 'users', A.uid)));
  await assertFails(setDoc(doc(as(B), 'users', A.uid), { uid: A.uid, phoneNumber: A.phone, username: 'hijack' }));
  await assertFails(getDoc(doc(env.unauthenticatedContext().firestore(), 'users', A.uid)));
});

// ─── Member recommendations (private corners) ───────────────────────────────────────────────
// Alice owns CORNER; Bob is a member; Carol is in Corners (handle "carol") but not in the corner.
const rec = (extra = {}) => ({ byUid: B.uid, byUsername: 'bob', createdAt: 1, targetUid: C.uid, targetUsername: 'carol', ...extra });
const phoneRec = (extra = {}) => ({ byUid: B.uid, byUsername: 'bob', createdAt: 1, phone: '+15550000009', name: 'Dana', ...extra });
const recRef = (u, id) => doc(as(u), 'corners', CORNER, 'recommendations', id);

async function seedMemberBob() {
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await setDoc(doc(db, 'corners', CORNER), {
      name: 'Test Corner', ownerUid: A.uid, isPublic: false, memberUids: [A.uid, B.uid], lastActivityAt: 1,
    });
    await setDoc(doc(db, 'usernames', 'carol'), { uid: C.uid });
    await setDoc(doc(db, 'usernames', 'bob'), { uid: B.uid });
  });
}

test('a member can recommend someone already in Corners, by handle', async () => {
  await seedMemberBob();
  await assertSucceeds(setDoc(recRef(B, `u_${C.uid}`), rec()));
});

test('a recommendation by handle must name a real handle and the matching uid', async () => {
  await seedMemberBob();
  await assertFails(setDoc(recRef(B, `u_${C.uid}`), rec({ targetUsername: 'nobody' })));    // no such handle
  await assertFails(setDoc(recRef(B, `u_${C.uid}`), rec({ targetUsername: 'bob' })));       // handle belongs to someone else
  await assertFails(setDoc(recRef(B, 'u_wrong'), rec()));                                    // id doesn't match the uid
  await assertFails(setDoc(recRef(B, `u_${B.uid}`), rec({ targetUid: B.uid, targetUsername: 'bob' }))); // yourself
  await assertFails(setDoc(recRef(B, `u_${A.uid}`), rec({ targetUid: A.uid, targetUsername: 'alice' }))); // already a member
});

test('a member can recommend by phone number, with or without the contact name', async () => {
  await seedMemberBob();
  await assertSucceeds(setDoc(recRef(B, 'p_+15550000009'), phoneRec()));
  const { name, ...noName } = phoneRec({ phone: '+15550000008' });
  await assertSucceeds(setDoc(recRef(B, 'p_+15550000008'), noName));
  await assertFails(setDoc(recRef(B, 'p_+15550000007'), phoneRec({ phone: '555' })));                // not E.164
  await assertFails(setDoc(recRef(B, 'p_wrong'), phoneRec()));                                         // id mismatch
  await assertFails(setDoc(recRef(B, 'p_+15550000009'), phoneRec({ extra: 1 })));                     // extra field
  await assertFails(setDoc(recRef(B, 'p_+15550000009'), phoneRec({ name: 'x'.repeat(61) })));         // too long
});

test('only members recommend, never as someone else, never the owner, never in a public corner', async () => {
  await seedMemberBob();
  await assertFails(setDoc(recRef(C, `u_${C.uid}`), rec({ byUid: C.uid, targetUid: C.uid })));       // not a member
  await assertFails(setDoc(recRef(B, `u_${C.uid}`), rec({ byUid: A.uid, byUsername: 'alice' })));    // forged author
  await assertFails(setDoc(recRef(A, `u_${C.uid}`), rec({ byUid: A.uid, byUsername: 'alice' })));    // the owner just invites
  await env.withSecurityRulesDisabled(async (ctx) => {
    await setDoc(doc(ctx.firestore(), 'corners', CORNER), {
      name: 'Test Corner', ownerUid: A.uid, isPublic: true, memberUids: [A.uid, B.uid], lastActivityAt: 1,
    });
  });
  await assertFails(setDoc(recRef(B, `u_${C.uid}`), rec()));                                         // public corners use requests
});

test('the same person cannot be recommended twice, and a recommendation cannot be edited', async () => {
  await seedMemberBob();
  await assertSucceeds(setDoc(recRef(B, `u_${C.uid}`), rec()));
  await assertFails(setDoc(recRef(B, `u_${C.uid}`), rec({ createdAt: 2 })));
  await assertFails(updateDoc(recRef(B, `u_${C.uid}`), { createdAt: 2 }));
});

test('recommendations are seen only by the owner and the member who made them', async () => {
  await seedMemberBob();
  await env.withSecurityRulesDisabled(async (ctx) => {
    await setDoc(doc(ctx.firestore(), 'corners', CORNER, 'recommendations', `u_${C.uid}`), rec());
    await setDoc(doc(ctx.firestore(), 'corners', CORNER, 'recommendations', 'p_+15550000009'), phoneRec({ byUid: A.uid }));
  });
  const coll = (u) => collection(as(u), 'corners', CORNER, 'recommendations');
  const all = await assertSucceeds(getDocs(coll(A)));
  if (all.size !== 2) throw new Error(`owner should see 2, got ${all.size}`);
  const mine = await assertSucceeds(getDocs(query(coll(B), where('byUid', '==', B.uid))));
  if (mine.size !== 1) throw new Error(`member should see their 1, got ${mine.size}`);
  await assertFails(getDocs(coll(B)));                                         // not everyone's
});

test('withdrawing: the recommender or the owner can delete one; nobody else', async () => {
  await seedMemberBob();
  await env.withSecurityRulesDisabled(async (ctx) => {
    await setDoc(doc(ctx.firestore(), 'corners', CORNER, 'recommendations', `u_${C.uid}`), rec());
  });
  await assertFails(deleteDoc(recRef(C, `u_${C.uid}`)));
  await assertSucceeds(deleteDoc(recRef(B, `u_${C.uid}`)));
  await env.withSecurityRulesDisabled(async (ctx) => {
    await setDoc(doc(ctx.firestore(), 'corners', CORNER, 'recommendations', `u_${C.uid}`), rec());
  });
  await assertSucceeds(deleteDoc(recRef(A, `u_${C.uid}`)));
});

// ─── Invites addressed to a uid (from an approved recommendation) ────────────────────────────
const uidInvite = (extra = {}) => ({
  cornerId: CORNER, cornerName: 'Test Corner', inviteeUid: C.uid, inviteeUsername: 'carol',
  invitedByUid: A.uid, invitedByUsername: 'alice', createdAt: 1, ...extra,
});
const uidInviteId = (uid = C.uid) => `${uid}_${CORNER}`;

test('the owner can invite someone already in Corners by uid; no one else can', async () => {
  await assertSucceeds(setDoc(doc(as(A), 'invites', uidInviteId()), uidInvite()));
  await assertFails(setDoc(doc(as(B), 'invites', uidInviteId()), uidInvite({ invitedByUid: B.uid })));
  await assertFails(setDoc(doc(as(A), 'invites', 'wrong-id'), uidInvite()));
  await assertFails(setDoc(doc(as(A), 'invites', uidInviteId()), uidInvite({ phone: C.phone })));   // can't be both shapes
  await assertFails(setDoc(doc(as(A), 'invites', uidInviteId()), uidInvite({ extra: 1 })));
});

test('a uid invite is seen and answered only by that person and the owner', async () => {
  await env.withSecurityRulesDisabled(async (ctx) => {
    await setDoc(doc(ctx.firestore(), 'invites', uidInviteId()), uidInvite());
  });
  const mine = await assertSucceeds(getDocs(query(collection(as(C), 'invites'), where('inviteeUid', '==', C.uid))));
  if (mine.size !== 1) throw new Error(`expected 1 invite, got ${mine.size}`);
  await assertFails(getDoc(doc(as(B), 'invites', uidInviteId())));
  await assertSucceeds(getDoc(doc(as(A), 'invites', uidInviteId())));
  await assertFails(deleteDoc(doc(as(B), 'invites', uidInviteId())));
  await assertSucceeds(deleteDoc(doc(as(C), 'invites', uidInviteId())));
});

test('accepting a uid invite adds exactly the invitee; without one they cannot join', async () => {
  const join = (u) => { const db = as(u); const b = writeBatch(db); b.update(doc(db, 'corners', CORNER), { memberUids: arrayUnion(u.uid) }); return b; };
  await assertFails(join(C).commit());                                                              // no invite yet
  await env.withSecurityRulesDisabled(async (ctx) => {
    await setDoc(doc(ctx.firestore(), 'invites', uidInviteId()), uidInvite());
  });
  await assertFails(join({ uid: 'dave', phone: '+15550000004' }).commit());                         // someone else's invite
  const dbC = as(C);
  const b = writeBatch(dbC);
  b.update(doc(dbC, 'corners', CORNER), { memberUids: arrayUnion(C.uid) });
  b.delete(doc(dbC, 'invites', uidInviteId()));
  await assertSucceeds(b.commit());
});

// ── Analytics events (src/analytics/track.ts) ───────────────────────────────────────────────────
const { addDoc, serverTimestamp } = require('firebase/firestore');
const event = (extra = {}) => ({
  name: 'intro_step', props: { step: 'about', index: 0, path: 'fresh' }, installId: 'abc123',
  uid: null, at: 1, serverAt: serverTimestamp(), platform: 'ios', version: '0.2.0', ...extra,
});

test('events: anyone may add a well-formed event; nobody can read, change or delete one', async () => {
  const anon = env.unauthenticatedContext().firestore();
  await assertSucceeds(addDoc(collection(anon, 'events'), event({ name: 'auth_viewed', props: {} })));
  await assertSucceeds(addDoc(collection(as(A), 'events'), event({ uid: A.uid })));
  await assertSucceeds(addDoc(collection(as(A), 'events'), event({ uid: A.uid, name: 'handle_chosen', props: { typed: true } })));
  await assertFails(getDocs(collection(as(A), 'events')));
  await env.withSecurityRulesDisabled(async (ctx) => {
    await setDoc(doc(ctx.firestore(), 'events', 'e1'), { name: 'app_open' });
  });
  await assertFails(getDoc(doc(as(A), 'events', 'e1')));
  await assertFails(updateDoc(doc(as(A), 'events', 'e1'), { name: 'auth_viewed' }));
  await assertFails(deleteDoc(doc(as(A), 'events', 'e1')));
});

test('events: no posing as someone else, no unknown names or fields, the server sets the time', async () => {
  const anon = env.unauthenticatedContext().firestore();
  await assertFails(addDoc(collection(anon, 'events'), event({ uid: A.uid })));              // signed out, claims Alice
  await assertFails(addDoc(collection(as(B), 'events'), event({ uid: A.uid })));             // Bob claims Alice
  await assertFails(addDoc(collection(as(A), 'events'), event({ name: 'anything_else' })));
  await assertFails(addDoc(collection(as(A), 'events'), event({ phone: A.phone })));         // extra field
  await assertFails(addDoc(collection(as(A), 'events'), event({ props: { text: 'hello' } }))); // unknown prop
  await assertFails(addDoc(collection(as(A), 'events'), event({ props: { step: 'x'.repeat(61) } })));
  await assertFails(addDoc(collection(as(A), 'events'), event({ props: { index: 'one' } })));
  await assertFails(addDoc(collection(as(A), 'events'), event({ serverAt: 5 })));            // not the server's clock
  await assertFails(addDoc(collection(as(A), 'events'), event({ platform: 'windows' })));
});

test('trends: everyone signed in reads the shared summary; only the server writes it', async () => {
  await env.withSecurityRulesDisabled(async (ctx) => {
    await setDoc(doc(ctx.firestore(), 'trends', 'current'), { albums: [], updatedAt: 1 });
  });
  await assertSucceeds(getDoc(doc(as(C), 'trends', 'current')));
  await assertFails(getDoc(doc(env.unauthenticatedContext().firestore(), 'trends', 'current')));
  await assertFails(setDoc(doc(as(A), 'trends', 'current'), { albums: [] }));
  // The hand-made samples are only for the server job.
  await env.withSecurityRulesDisabled(async (ctx) => {
    await setDoc(doc(ctx.firestore(), 'trendSeeds', 'current'), { artists: [] });
  });
  await assertFails(getDoc(doc(as(A), 'trendSeeds', 'current')));
  await assertFails(setDoc(doc(as(A), 'trendSeeds', 'current'), { artists: [] }));
  await assertSucceeds(addDoc(collection(as(A), 'events'), event({ uid: A.uid, name: 'trend_tapped', props: { kind: 'album' } })));
});

test("trends: a private corner's top drops are for its members; a person's nudge is for them alone", async () => {
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await setDoc(doc(db, 'corners', CORNER, 'trendStats', 'week'), { topDrops: [], updatedAt: 1 });
    await setDoc(doc(db, 'corners', 'pub', 'trendStats', 'week'), { topDrops: [], updatedAt: 1 });
    await setDoc(doc(db, 'corners', 'pub'), { name: 'Pub', ownerUid: B.uid, isPublic: true, memberUids: [B.uid], lastActivityAt: 1 });
    await setDoc(doc(db, 'profiles', A.uid, 'trendNudges', 'current'), { kind: 'album', title: 'x', corners: 3 });
  });
  await assertSucceeds(getDoc(doc(as(A), 'corners', CORNER, 'trendStats', 'week')));   // member
  await assertFails(getDoc(doc(as(C), 'corners', CORNER, 'trendStats', 'week')));      // not in this private corner
  await assertSucceeds(getDoc(doc(as(C), 'corners', 'pub', 'trendStats', 'week')));    // public corner
  await assertFails(setDoc(doc(as(A), 'corners', CORNER, 'trendStats', 'week'), { topDrops: [] }));
  await assertSucceeds(getDoc(doc(as(A), 'profiles', A.uid, 'trendNudges', 'current')));
  await assertFails(getDoc(doc(as(B), 'profiles', A.uid, 'trendNudges', 'current')));
  await assertFails(setDoc(doc(as(A), 'profiles', A.uid, 'trendNudges', 'current'), { kind: 'album' }));
});

// ── My Saves ────────────────────────────────────────────────────────────────
// CORNER (private): Alice and Bob are members; Bob dropped p-drop and wrote the take p-take.
// 'pub' (public): Bob alone, with his drop p-pub. Carol is in neither.
async function seedSaves() {
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await updateDoc(doc(db, 'corners', CORNER), { memberUids: [A.uid, B.uid] });
    await setDoc(doc(db, 'corners', 'pub'), { name: 'Pub', ownerUid: B.uid, isPublic: true, memberUids: [B.uid], lastActivityAt: 1 });
    const drop = { uid: B.uid, username: 'bob', text: 'listen', link: 'https://x.test/a', linkMeta: { title: 'Waylon Jennings - Waymore Blues', source: 'apple', url: 'https://x.test/a' }, reactions: {}, createdAt: 100 };
    await setDoc(doc(db, 'corners', CORNER, 'posts', 'p-drop'), drop);
    await setDoc(doc(db, 'corners', CORNER, 'posts', 'p-take'), { uid: B.uid, username: 'bob', kind: 'text', text: "Didn't think I'd like this...but I was wrong.", reactions: {}, createdAt: 200 });
    await setDoc(doc(db, 'corners', 'pub', 'posts', 'p-pub'), { ...drop, createdAt: 300 });
    await setDoc(doc(db, 'releases', 'rel-1'), { title: 'Ow', artist: 'Sylvan Esso', commentCount: 0 });
  });
}
const dropSave = (extra = {}) => ({
  kind: 'drop', savedAt: 1, postedAt: 100, from: 'bob', fromUid: B.uid, cornerId: CORNER, postId: 'p-drop',
  title: 'Waylon Jennings - Waymore Blues', link: 'https://x.test/a', ...extra,
});
const takeSave = (extra = {}) => ({
  kind: 'take', savedAt: 1, postedAt: 200, from: 'bob', fromUid: B.uid, cornerId: CORNER, postId: 'p-take',
  text: "Didn't think I'd like this...but I was wrong.", ...extra,
});
const saveRef = (u, id) => doc(as(u), 'profiles', u.uid, 'saves', id);

test("saves: a member saves someone else's drop or take; the copy must match the original", async () => {
  await seedSaves();
  await assertSucceeds(setDoc(saveRef(A, `p_${CORNER}_p-drop`), dropSave()));
  await assertSucceeds(setDoc(saveRef(A, `p_${CORNER}_p-take`), takeSave()));
  // Words that aren't what Bob said, the wrong author, the wrong date, or a link on a take.
  await env.withSecurityRulesDisabled(async (ctx) => {
    await deleteDoc(doc(ctx.firestore(), 'profiles', A.uid, 'saves', `p_${CORNER}_p-take`));
    await deleteDoc(doc(ctx.firestore(), 'profiles', A.uid, 'saves', `p_${CORNER}_p-drop`));
  });
  await assertFails(setDoc(saveRef(A, `p_${CORNER}_p-take`), takeSave({ text: 'Bob says this is bad' })));
  await assertFails(setDoc(saveRef(A, `p_${CORNER}_p-take`), takeSave({ fromUid: C.uid })));
  await assertFails(setDoc(saveRef(A, `p_${CORNER}_p-take`), takeSave({ postedAt: 5 })));
  await assertFails(setDoc(saveRef(A, `p_${CORNER}_p-take`), takeSave({ link: 'https://x.test' })));
  // A drop saved as a take (or the other way round), a different link, or an id that doesn't match.
  await assertFails(setDoc(saveRef(A, `p_${CORNER}_p-drop`), takeSave({ postId: 'p-drop', postedAt: 100 })));
  await assertFails(setDoc(saveRef(A, `p_${CORNER}_p-other`), dropSave()));
  await assertFails(setDoc(saveRef(A, `p_${CORNER}_p-x`), dropSave({ postId: 'p-x' })));
  await assertFails(setDoc(saveRef(A, `p_${CORNER}_p-drop`), dropSave({ link: 'https://evil.test' })));
  await assertFails(setDoc(saveRef(A, `p_${CORNER}_p-drop`), dropSave({ extra: 1 })));
  // Saves are never edited.
  await assertSucceeds(setDoc(saveRef(A, `p_${CORNER}_p-drop`), dropSave()));
  await assertFails(updateDoc(saveRef(A, `p_${CORNER}_p-drop`), { title: 'changed' }));
});

test("saves: your own drop but not your own take; never from a private corner you're not in; public corners are open", async () => {
  await seedSaves();
  await assertSucceeds(setDoc(saveRef(B, `p_${CORNER}_p-drop`), dropSave()));                    // Bob's own drop
  await assertFails(setDoc(saveRef(B, `p_${CORNER}_p-take`), takeSave()));                       // Bob's own words
  await assertFails(setDoc(saveRef(C, `p_${CORNER}_p-drop`), dropSave()));                       // Carol isn't in CORNER
  await assertSucceeds(setDoc(saveRef(C, 'p_pub_p-pub'), dropSave({ cornerId: 'pub', postId: 'p-pub', postedAt: 300 })));
  await assertFails(setDoc(doc(as(C), 'profiles', A.uid, 'saves', 'p_pub_p-pub'), dropSave({ cornerId: 'pub', postId: 'p-pub', postedAt: 300 })));   // not her list
});

test('saves: releases by id, only ones that exist; private to their owner', async () => {
  await seedSaves();
  const rel = (extra = {}) => ({ kind: 'release', savedAt: 1, postedAt: 9, from: 'New Releases', releaseId: 'rel-1', title: 'Ow', artist: 'Sylvan Esso', ...extra });
  await assertSucceeds(setDoc(saveRef(A, 'r_rel-1'), rel()));
  await assertFails(setDoc(saveRef(A, 'r_rel-2'), rel({ releaseId: 'rel-2' })));                 // no such release
  await assertFails(setDoc(saveRef(A, 'r_other'), rel()));                                       // id must say which
  await assertFails(setDoc(saveRef(A, 'r_rel-1b'), rel({ releaseId: 'rel-1b', cornerId: CORNER })));
  await assertSucceeds(getDoc(saveRef(A, 'r_rel-1')));
  await assertFails(getDoc(doc(as(B), 'profiles', A.uid, 'saves', 'r_rel-1')));                  // nobody else reads them
  await assertFails(deleteDoc(doc(as(B), 'profiles', A.uid, 'saves', 'r_rel-1')));
  await assertSucceeds(deleteDoc(saveRef(A, 'r_rel-1')));
  // The old saved-releases records can still be read and removed by their owner (to move them over).
  await env.withSecurityRulesDisabled(async (ctx) => { await setDoc(doc(ctx.firestore(), 'savedReleases', `${A.uid}_rel-1`), { uid: A.uid, releaseId: 'rel-1', savedAt: 1 }); });
  await assertSucceeds(getDocs(query(collection(as(A), 'savedReleases'), where('uid', '==', A.uid))));
  await assertSucceeds(deleteDoc(doc(as(A), 'savedReleases', `${A.uid}_rel-1`)));
});

test("saves: the public copy is readable by anyone signed in and written only by the server; notices are the owner's", async () => {
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await setDoc(doc(db, 'profiles', A.uid, 'publicSaves', 'r_rel-1'), { kind: 'release', savedAt: 1, title: 'Ow' });
    await setDoc(doc(db, 'profiles', B.uid, 'notices', `saved_${CORNER}_p-drop`), { kind: 'saved', what: 'drop', count: 1, seen: false, updatedAt: 1, label: 'x', cornerId: CORNER, postId: 'p-drop' });
  });
  await assertSucceeds(getDoc(doc(as(C), 'profiles', A.uid, 'publicSaves', 'r_rel-1')));
  await assertFails(getDoc(doc(env.unauthenticatedContext().firestore(), 'profiles', A.uid, 'publicSaves', 'r_rel-1')));
  await assertFails(setDoc(doc(as(A), 'profiles', A.uid, 'publicSaves', 'r_rel-2'), { kind: 'release', savedAt: 1, title: 'Fake' }));
  await assertFails(deleteDoc(doc(as(A), 'profiles', A.uid, 'publicSaves', 'r_rel-1')));
  const notice = (u) => doc(as(u), 'profiles', B.uid, 'notices', `saved_${CORNER}_p-drop`);
  await assertSucceeds(getDoc(notice(B)));
  await assertFails(getDoc(notice(A)));
  await assertSucceeds(updateDoc(notice(B), { seen: true }));
  await assertFails(updateDoc(notice(B), { count: 99 }));
  await assertFails(setDoc(doc(as(B), 'profiles', B.uid, 'notices', 'fake'), { kind: 'saved', count: 1 }));
  await assertSucceeds(deleteDoc(notice(B)));
  await assertSucceeds(addDoc(collection(as(A), 'events'), event({ uid: A.uid, name: 'item_saved', props: { kind: 'drop' } })));
});
