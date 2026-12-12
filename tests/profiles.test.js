// Run with: npm run test:rules   (needs Java; starts the Firestore emulator)
// Compiles src/firebase/profiles.ts and runs its real functions against the emulator under the
// real firestore.rules, so the client code and the rules are checked together.
const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');
const { initializeTestEnvironment, assertSucceeds, assertFails } = require('@firebase/rules-unit-testing');
const { doc, getDoc, setDoc, updateDoc, deleteDoc, collectionGroup, query, where, orderBy, arrayUnion, arrayRemove } = require('firebase/firestore');

const out = path.join(__dirname, '.build');
try {
  execSync(
    `npx tsc src/firebase/profiles.ts --outDir ${out} --module commonjs --target es2020 --skipLibCheck --esModuleInterop`,
    { cwd: path.join(__dirname, '..'), stdio: 'pipe' },
  );
} catch (e) {
  // tsc still emits when it reports the app's known firebase/auth typing error (config.ts, which
  // profiles.ts only reaches through a type import); anything else will show up as a missing file.
}
if (!fs.existsSync(path.join(out, 'profiles.js'))) throw new Error('profiles.ts did not compile');
const P = require(path.join(out, 'profiles.js'));

const A = { uid: 'alice', phone: '+15550000001' };
const B = { uid: 'bob', phone: '+15550000002' };
let env;
const as = (u) => env.authenticatedContext(u.uid, { phone_number: u.phone }).firestore();

before(async () => {
  env = await initializeTestEnvironment({
    projectId: 'profiles-test',
    firestore: { rules: fs.readFileSync(path.join(__dirname, '../firestore.rules'), 'utf8') },
  });
});
after(() => env.cleanup());
beforeEach(() => env.clearFirestore());

const claim = (u, username, genres = ['punk']) =>
  P.createAccount(as(u), { uid: u.uid, phoneNumber: u.phone, username, genres });

test('createAccount reserves the handle and writes a profile without the phone number', async () => {
  const me = await claim(A, 'Alice_B');
  assert.equal(me.username, 'alice_b');
  assert.equal(me.phoneNumber, A.phone);
  const prof = (await getDoc(doc(as(B), 'profiles', A.uid))).data();
  assert.equal(prof.username, 'alice_b');
  assert.equal('phoneNumber' in prof, false);
  assert.deepEqual((await getDoc(doc(as(B), 'usernames', 'alice_b'))).data(), { uid: A.uid });
});

test('a taken handle is refused, case-insensitively, and nothing is half-written', async () => {
  await claim(A, 'jon');
  await assert.rejects(claim(B, 'JON'), { code: 'permission-denied' });
  assert.equal((await getDoc(doc(as(B), 'profiles', B.uid))).exists(), false);
  assert.equal(await P.isUsernameAvailable(as(B), 'Jon'), false);
  assert.equal(await P.isUsernameAvailable(as(B), 'someone_else'), true);
});

test('a profile cannot point at a handle someone else holds, or at none', async () => {
  await claim(A, 'jon');
  const db = as(B);
  await assertFails(setDoc(doc(db, 'profiles', B.uid), { uid: B.uid, username: 'jon', genres: [], createdAt: 1 }));
  await assertFails(setDoc(doc(db, 'profiles', B.uid), { uid: B.uid, username: 'unreserved', genres: [], createdAt: 1 }));
});

test('nobody can write another person\'s profile or reserve a handle for them', async () => {
  await claim(A, 'jon');
  await assertFails(updateDoc(doc(as(B), 'profiles', A.uid), { bio: 'hacked' }));
  await assertFails(setDoc(doc(as(B), 'usernames', 'sneaky'), { uid: A.uid }));
  await assertFails(deleteDoc(doc(as(A), 'usernames', 'jon')));
  await assertFails(updateDoc(doc(as(A), 'usernames', 'jon'), { uid: B.uid }));
  await assertFails(setDoc(doc(as(A), 'usernames', 'ab'), { uid: A.uid }));
  await assertFails(setDoc(doc(as(A), 'usernames', 'Has_Caps'), { uid: A.uid }));
});

test('you can edit your own name, bio, avatar and genres, but not your handle', async () => {
  await claim(A, 'jon');
  await assertSucceeds(P.updateProfile(as(A), A.uid, {
    displayName: 'Jon M', bio: 'Slowdive completist.', avatar: { color: 'rose', emoji: '🎸' }, genres: ['shoegaze', 'doom'],
  }));
  const p = (await getDoc(doc(as(B), 'profiles', A.uid))).data();
  assert.equal(p.displayName, 'Jon M');
  assert.deepEqual(p.avatar, { color: 'rose', emoji: '🎸' });
  assert.equal(p.username, 'jon');
  await assertFails(updateDoc(doc(as(A), 'profiles', A.uid), { username: 'newhandle' }));
});

test('profile text limits are enforced', async () => {
  await claim(A, 'jon');
  await assertFails(P.updateProfile(as(A), A.uid, { bio: 'x'.repeat(161) }));
  await assertFails(P.updateProfile(as(A), A.uid, { displayName: 'x'.repeat(41) }));
  await assertSucceeds(P.updateProfile(as(A), A.uid, { bio: 'x'.repeat(160), displayName: 'x'.repeat(40) }));
});

test('the profile screen\'s edits go through: cleared fields, empty avatar, changed emoji, up to 12 genres', async () => {
  await claim(A, 'alice_one');
  await assertSucceeds(P.updateProfile(as(A), A.uid, { displayName: 'Alice', bio: 'Loud records', genres: ['metal', 'doom'], avatar: { color: 'plum', emoji: '🎸' } }));
  // Clearing the name and bio, and going back to the default avatar, sends empty values.
  await assertSucceeds(P.updateProfile(as(A), A.uid, { displayName: '', bio: '', genres: ['metal'], avatar: {} }));
  const snap = await getDoc(doc(as(A), 'profiles', A.uid));
  assert.strictEqual(snap.data().username, 'alice_one');
  assert.deepStrictEqual(snap.data().avatar, {});
  const twelve = Array.from({ length: 12 }, (_, i) => 'g' + i);
  await assertSucceeds(P.updateProfile(as(A), A.uid, { genres: twelve }));
  await assertFails(P.updateProfile(as(A), A.uid, { genres: [...twelve, 'g12'] }));
});

test('you can move to a new handle: it is reserved, the old one is released and the profile follows', async () => {
  await claim(A, 'alice_one');
  assert.strictEqual(await P.changeUsername(as(A), A.uid, 'alice_one', 'Alice_Two'), 'alice_two');
  const prof = await getDoc(doc(as(A), 'profiles', A.uid));
  assert.strictEqual(prof.data().username, 'alice_two');
  assert.strictEqual((await getDoc(doc(as(A), 'usernames', 'alice_two'))).data().uid, A.uid);
  assert.strictEqual((await getDoc(doc(as(A), 'usernames', 'alice_one'))).exists(), false);
  assert.strictEqual((await getDoc(doc(as(A), 'users', A.uid))).data().username, 'alice_two');
});

test('a taken handle cannot be moved to, and nothing changes when it is refused', async () => {
  await claim(A, 'alice_one');
  await claim(B, 'bob_one');
  await assert.rejects(P.changeUsername(as(A), A.uid, 'alice_one', 'bob_one'));
  assert.strictEqual((await getDoc(doc(as(A), 'profiles', A.uid))).data().username, 'alice_one');
  assert.strictEqual((await getDoc(doc(as(A), 'usernames', 'alice_one'))).data().uid, A.uid);
  assert.strictEqual((await getDoc(doc(as(A), 'usernames', 'bob_one'))).data().uid, B.uid);
});

test('a released handle can be claimed by someone else', async () => {
  await claim(A, 'alice_one');
  await P.changeUsername(as(A), A.uid, 'alice_one', 'alice_two');
  await claim(B, 'alice_one');
  assert.strictEqual((await getDoc(doc(as(B), 'profiles', B.uid))).data().username, 'alice_one');
});

test('the rules refuse partial or hostile handle moves', async () => {
  await claim(A, 'alice_one');
  await claim(B, 'bob_one');
  // Reserve a new handle and switch the profile but keep the old reservation: two handles.
  const { writeBatch } = require('firebase/firestore');
  const fa = as(A);
  let b = writeBatch(fa);
  b.set(doc(fa, 'usernames', 'alice_two'), { uid: A.uid });
  b.update(doc(fa, 'profiles', A.uid), { username: 'alice_two' });
  await assertFails(b.commit());
  // Release the handle you are still using.
  b = writeBatch(fa);
  b.delete(doc(fa, 'usernames', 'alice_one'));
  await assertFails(b.commit());
  // Switch the profile to a handle nobody reserved for you.
  b = writeBatch(fa);
  b.update(doc(fa, 'profiles', A.uid), { username: 'ghost_name' });
  await assertFails(b.commit());
  // Free or take over somebody else's handle.
  await assertFails(deleteDoc(doc(fa, 'usernames', 'bob_one')));
  b = writeBatch(fa);
  b.update(doc(fa, 'profiles', B.uid), { username: 'alice_one' });
  await assertFails(b.commit());
  // Bad handle shape.
  await assert.rejects(P.changeUsername(as(A), A.uid, 'alice_one', 'Bad Name!'));
  assert.strictEqual((await getDoc(doc(as(A), 'profiles', A.uid))).data().username, 'alice_one');
});

test('signed-out visitors can read nothing', async () => {
  await claim(A, 'jon');
  const anon = env.unauthenticatedContext().firestore();
  await assertFails(getDoc(doc(anon, 'profiles', A.uid)));
  await assertFails(getDoc(doc(anon, 'usernames', 'jon')));
});

test('ensureProfile migrates an old account and keeps an existing profile', async () => {
  const legacy = { username: 'Jon', genres: ['doom'], createdAt: 5 };
  const me = await P.ensureProfile(as(A), A.uid, A.phone, legacy);
  assert.equal(me.username, 'jon');
  assert.deepEqual(me.genres, ['doom']);
  assert.equal(me.createdAt, 5);
  // Run again: returns the same profile, writes nothing new.
  const again = await P.ensureProfile(as(A), A.uid, A.phone, { username: 'other', genres: [], createdAt: 9 });
  assert.equal(again.username, 'jon');
});

test('ensureProfile gives a duplicate legacy handle a numeric suffix', async () => {
  await P.ensureProfile(as(A), A.uid, A.phone, { username: 'jon', genres: [], createdAt: 1 });
  const b = await P.ensureProfile(as(B), B.uid, B.phone, { username: 'jon', genres: [], createdAt: 2 });
  assert.equal(b.username, 'jon2');
});

test('ensureProfile returns null when there is no profile and no legacy record', async () => {
  assert.equal(await P.ensureProfile(as(A), A.uid, A.phone, null), null);
});

// ── Favorite artists and the collection ───────────────────────────────────────────────────────
const { getDocs, collection } = require('firebase/firestore');
const artist = (n) => ({ id: String(n), name: 'Artist ' + n, image: `https://img/${n}.jpg` });

test('you can pin up to four favorite artists, and not a fifth', async () => {
  await claim(A, 'alice_one');
  const saved = await P.setFavoriteArtists(as(A), A.uid, [1, 2, 3, 4].map(artist));
  assert.equal(saved.length, 4);
  const prof = (await getDoc(doc(as(B), 'profiles', A.uid))).data();
  assert.deepStrictEqual(prof.favoriteArtists.map(a => a.id), ['1', '2', '3', '4']);
  // Five is refused by the rules even if the client helper were bypassed.
  await assertFails(updateDoc(doc(as(A), 'profiles', A.uid), { favoriteArtists: [1, 2, 3, 4, 5].map(artist) }));
});

test('an artist with no photo saves without an image key', async () => {
  await claim(A, 'alice_one');
  await assertSucceeds(P.setFavoriteArtists(as(A), A.uid, [{ id: '9', name: 'No Photo', image: undefined }]));
  const prof = (await getDoc(doc(as(A), 'profiles', A.uid))).data();
  assert.deepStrictEqual(prof.favoriteArtists, [{ id: '9', name: 'No Photo' }]);
});

test('nobody else can change your favorite artists', async () => {
  await claim(A, 'alice_one');
  await assertFails(P.setFavoriteArtists(as(B), A.uid, [artist(1)]));
});

test('your collection takes any number of albums, newest first, readable by other signed-in people', async () => {
  await claim(A, 'alice_one');
  for (let i = 1; i <= 30; i++) {
    await assertSucceeds(P.addToCollection(as(A), A.uid, { id: String(100 + i), title: 'Album ' + i, artist: 'Band', cover: `https://img/${i}.jpg` }));
  }
  const seen = await new Promise((resolve, reject) => {
    const off = P.subscribeToCollection(as(B), A.uid, albums => { off(); resolve(albums); }, reject);
  });
  assert.equal(seen.length, 30);
  assert.ok(seen[0].addedAt >= seen[29].addedAt);
  assert.equal(seen[0].id.length, 3);
});

test('a cover is optional, and an album already in the collection is not written again', async () => {
  await claim(A, 'alice_one');
  await assertSucceeds(P.addToCollection(as(A), A.uid, { id: '7', title: 'Same', artist: 'Band' }));
  // The second write would be an update, which the rules refuse; the screen skips albums you have.
  await assertFails(P.addToCollection(as(A), A.uid, { id: '7', title: 'Same', artist: 'Band' }));
  const snap = await getDocs(collection(as(A), 'profiles', A.uid, 'collection'));
  assert.equal(snap.docs.length, 1);
  assert.equal('cover' in snap.docs[0].data(), false);
});

test('only you can add to or remove from your collection', async () => {
  await claim(A, 'alice_one');
  await assertFails(P.addToCollection(as(B), A.uid, { id: '5', title: 'Nope', artist: 'Band' }));
  await P.addToCollection(as(A), A.uid, { id: '5', title: 'Mine', artist: 'Band' });
  await assertFails(P.removeFromCollection(as(B), A.uid, '5'));
  await assertSucceeds(P.removeFromCollection(as(A), A.uid, '5'));
  assert.equal((await getDoc(doc(as(A), 'profiles', A.uid, 'collection', '5'))).exists(), false);
});

test('collection entries are checked: bad id, extra fields, oversize text, and signed-out reads', async () => {
  await claim(A, 'alice_one');
  const ref = (id) => doc(as(A), 'profiles', A.uid, 'collection', id);
  await assertFails(setDoc(ref('bad id!'), { title: 't', artist: 'a', addedAt: 1 }));
  await assertFails(setDoc(ref('1'), { title: 't', artist: 'a', addedAt: 1, extra: true }));
  await assertFails(setDoc(ref('1'), { title: 'x'.repeat(201), artist: 'a', addedAt: 1 }));
  await assertFails(setDoc(ref('1'), { title: 't', addedAt: 1 }));
  await assertSucceeds(setDoc(ref('1'), { title: 't', artist: 'a', addedAt: 1 }));
  // Updates are not allowed.
  await assertFails(updateDoc(ref('1'), { title: 'changed' }));
  const anon = env.unauthenticatedContext().firestore();
  await assertFails(getDocs(collection(anon, 'profiles', A.uid, 'collection')));
});

test('the album catalog is readable by signed-in people and writable by no one', async () => {
  await env.withSecurityRulesDisabled(async ctx => {
    await setDoc(doc(ctx.firestore(), 'catalog', 'abc'), { title: 'Blue', artist: 'Joni Mitchell', year: 1971, rank: 3 });
  });
  await assertSucceeds(getDoc(doc(as(A), 'catalog', 'abc')));
  await assertFails(setDoc(doc(as(A), 'catalog', 'abc'), { title: 'Changed' }));
  await assertFails(setDoc(doc(as(A), 'catalog', 'new'), { title: 'New' }));
  await assertFails(deleteDoc(doc(as(A), 'catalog', 'abc')));
  await assertFails(getDoc(doc(env.unauthenticatedContext().firestore(), 'catalog', 'abc')));
});

test('catalog reviews: one per person per album, only your own, only on catalog albums', async () => {
  await env.withSecurityRulesDisabled(async ctx => {
    await setDoc(doc(ctx.firestore(), 'catalog', 'abc'), { title: 'Blue', artist: 'Joni Mitchell', year: 1971, rank: 3 });
  });
  await claim(A, 'alice_b');
  await claim(B, 'bob_b');
  const rev = (uid) => doc(as(uid === A.uid ? A : B), 'catalog', 'abc', 'reviews', uid);
  const mine = { uid: A.uid, username: 'alice_b', text: 'A masterpiece.', createdAt: 5 };

  // Create: own uid as the doc id and in the data, the handle that is really yours, sensible text.
  await assertSucceeds(setDoc(rev(A.uid), mine));
  await assertFails(setDoc(doc(as(A), 'catalog', 'abc', 'reviews', B.uid), { ...mine }));            // someone else's id
  await assertFails(setDoc(doc(as(B), 'catalog', 'abc', 'reviews', B.uid), { ...mine, uid: A.uid })); // someone else's uid
  await assertFails(setDoc(doc(as(B), 'catalog', 'abc', 'reviews', B.uid), { uid: B.uid, username: 'alice_b', text: 'hi', createdAt: 5 })); // borrowed handle
  await assertFails(setDoc(doc(as(B), 'catalog', 'abc', 'reviews', B.uid), { uid: B.uid, username: 'bob_b', text: '', createdAt: 5 }));
  await assertFails(setDoc(doc(as(B), 'catalog', 'abc', 'reviews', B.uid), { uid: B.uid, username: 'bob_b', text: 'x'.repeat(1001), createdAt: 5 }));
  await assertFails(setDoc(doc(as(B), 'catalog', 'abc', 'reviews', B.uid), { uid: B.uid, username: 'bob_b', text: 'hi', createdAt: 5, extra: 1 }));
  await assertSucceeds(setDoc(doc(as(B), 'catalog', 'abc', 'reviews', B.uid), { uid: B.uid, username: 'bob_b', text: 'x'.repeat(1000), createdAt: 6 }));
  // Not on an album that isn't in the catalog.
  await assertFails(setDoc(doc(as(A), 'catalog', 'nope', 'reviews', A.uid), mine));

  // Read: any signed-in person; not signed out.
  await assertSucceeds(getDoc(doc(as(B), 'catalog', 'abc', 'reviews', A.uid)));
  await assertFails(getDoc(doc(env.unauthenticatedContext().firestore(), 'catalog', 'abc', 'reviews', A.uid)));

  // Update: only the text (and editedAt) of your own.
  await assertSucceeds(updateDoc(rev(A.uid), { text: 'Still a masterpiece.', editedAt: 9 }));
  await assertFails(updateDoc(rev(A.uid), { text: '' }));
  await assertFails(updateDoc(rev(A.uid), { username: 'someone_else' }));
  await assertFails(updateDoc(doc(as(B), 'catalog', 'abc', 'reviews', A.uid), { text: 'defaced' }));

  // Delete: yours only.
  await assertFails(deleteDoc(doc(as(B), 'catalog', 'abc', 'reviews', A.uid)));
  await assertSucceeds(deleteDoc(rev(A.uid)));
});

test('a person\'s reviews can be listed across albums (collection-group queries)', async () => {
  await env.withSecurityRulesDisabled(async ctx => {
    const f = ctx.firestore();
    await setDoc(doc(f, 'catalog', 'abc'), { title: 'Blue', artist: 'Joni Mitchell', year: 1971, rank: 3 });
    await setDoc(doc(f, 'catalog', 'def'), { title: 'Pet Sounds', artist: 'The Beach Boys', year: 1966, rank: 2 });
    await setDoc(doc(f, 'catalog', 'abc', 'reviews', A.uid), { uid: A.uid, username: 'alice_b', text: 'One', createdAt: 1 });
    await setDoc(doc(f, 'catalog', 'def', 'reviews', A.uid), { uid: A.uid, username: 'alice_b', text: 'Two', createdAt: 2 });
    await setDoc(doc(f, 'catalog', 'def', 'reviews', B.uid), { uid: B.uid, username: 'bob_b', text: 'Other', createdAt: 3 });
    await setDoc(doc(f, 'releases', 'r1', 'comments', 'c1'), { releaseId: 'r1', uid: A.uid, username: 'alice_b', text: 'Hi', createdAt: 4 });
  });
  const mine = query(collectionGroup(as(B), 'reviews'), where('uid', '==', A.uid), orderBy('createdAt', 'desc'));
  const snap = await assertSucceeds(getDocs(mine));
  assert.deepEqual(snap.docs.map(d => d.data().text), ['Two', 'One']);
  assert.equal(snap.docs[0].ref.parent.parent.id, 'def');
  // Not when signed out.
  await assertFails(getDocs(query(collectionGroup(env.unauthenticatedContext().firestore(), 'reviews'), where('uid', '==', A.uid))));
});

test('release comments by a person can be listed across releases (profile screen)', async () => {
  await env.withSecurityRulesDisabled(async ctx => {
    await setDoc(doc(ctx.firestore(), 'releases', 'r1', 'comments', 'c1'), { releaseId: 'r1', uid: A.uid, username: 'alice_b', text: 'Hi', createdAt: 4 });
  });
  await assertSucceeds(getDocs(query(collectionGroup(as(B), 'comments'), where('uid', '==', A.uid), orderBy('createdAt', 'desc'))));
});

test('catalog suggestions: private to the person, one per album, well formed', async () => {
  const mine = doc(as(A), 'profiles', A.uid, 'suggestions', 'joni_mitchell_blue');
  const ok = { title: 'Blue', artist: 'Joni Mitchell', cover: 'https://example.com/c.jpg', createdAt: 1 };
  await assertSucceeds(setDoc(mine, ok));
  await assertSucceeds(getDoc(mine));
  // Nobody else reads or writes yours, and signed-out people can't.
  await assertFails(getDoc(doc(as(B), 'profiles', A.uid, 'suggestions', 'joni_mitchell_blue')));
  await assertFails(setDoc(doc(as(B), 'profiles', A.uid, 'suggestions', 'other'), ok));
  await assertFails(setDoc(doc(env.unauthenticatedContext().firestore(), 'profiles', A.uid, 'suggestions', 'x1'), ok));
  // Asking again is an update, which is refused (the first one stands).
  await assertFails(setDoc(mine, { ...ok, createdAt: 2 }));
  // Shape: no extra fields, no empty or oversized text, id characters, no cover is fine.
  const col = k => doc(as(A), 'profiles', A.uid, 'suggestions', k);
  await assertSucceeds(setDoc(col('no_cover'), { title: 'T', artist: 'A', createdAt: 1 }));
  await assertFails(setDoc(col('extra'), { ...ok, note: 'hi' }));
  await assertFails(setDoc(col('empty'), { ...ok, title: '' }));
  await assertFails(setDoc(col('long'), { ...ok, artist: 'x'.repeat(201) }));
  await assertFails(setDoc(col('Bad Id'), ok));
  await assertFails(setDoc(col('missing_time'), { title: 'T', artist: 'A' }));
  // You can take one back.
  await assertSucceeds(deleteDoc(mine));
});

test('album review reactions: anyone signed in can add or remove only their own', async () => {
  await env.withSecurityRulesDisabled(async ctx => {
    const f = ctx.firestore();
    await setDoc(doc(f, 'catalog', 'abc'), { title: 'Blue', artist: 'Joni Mitchell', year: 1971, rank: 3 });
    await setDoc(doc(f, 'catalog', 'abc', 'reviews', A.uid), { uid: A.uid, username: 'alice_b', text: 'One', createdAt: 1 });
  });
  const ref = u => doc(as(u), 'catalog', 'abc', 'reviews', A.uid);
  // B reacts (the doc had no reactions yet).
  await assertSucceeds(updateDoc(ref(B), { 'reactions.🔥': arrayUnion(B.uid) }));
  // B cannot add someone else's uid, or remove someone else's reaction, or use another emoji.
  await assertFails(updateDoc(ref(B), { 'reactions.🌙': arrayUnion(A.uid) }));
  await assertFails(updateDoc(ref(B), { 'reactions.💩': arrayUnion(B.uid) }));
  await assertSucceeds(updateDoc(ref(A), { 'reactions.🔥': arrayUnion(A.uid) }));
  await assertFails(updateDoc(ref(B), { 'reactions.🔥': arrayRemove(A.uid) }));
  // B takes their own back; reactions can't ride along with other fields.
  await assertSucceeds(updateDoc(ref(B), { 'reactions.🔥': arrayRemove(B.uid) }));
  await assertFails(updateDoc(ref(B), { 'reactions.🔥': arrayUnion(B.uid), text: 'hijack' }));
  // The card suits work the same way, and a made-up character still doesn't.
  await assertSucceeds(updateDoc(ref(B), { 'reactions.♥': arrayUnion(B.uid) }));
  await assertSucceeds(updateDoc(ref(B), { 'reactions.♠': arrayUnion(B.uid) }));
  await assertFails(updateDoc(ref(B), { 'reactions.♥': arrayUnion(A.uid) }));
  await assertFails(updateDoc(ref(B), { 'reactions.★': arrayUnion(B.uid) }));
  await assertSucceeds(updateDoc(ref(B), { 'reactions.♥': arrayRemove(B.uid), 'reactions.♠': arrayRemove(B.uid) }));
  // Only the author can still change the text.
  await assertFails(updateDoc(ref(B), { text: 'hijack' }));
  await assertSucceeds(updateDoc(ref(A), { text: 'edited', editedAt: 5 }));
  assert.equal((await getDoc(ref(A))).data().reactions['🔥'].includes(A.uid), true);
});

test('reports: private, one per item, only for things that exist', async () => {
  await env.withSecurityRulesDisabled(async ctx => {
    const f = ctx.firestore();
    await setDoc(doc(f, 'catalog', 'abc'), { title: 'Blue', artist: 'Joni Mitchell', year: 1971, rank: 3 });
    await setDoc(doc(f, 'catalog', 'abc', 'reviews', A.uid), { uid: A.uid, username: 'alice_b', text: 'One', createdAt: 1 });
    await setDoc(doc(f, 'releases', 'r1', 'comments', 'c1'), { releaseId: 'r1', uid: A.uid, username: 'alice_b', text: 'Hi', createdAt: 4 });
  });
  const mine = k => doc(as(B), 'profiles', B.uid, 'reports', k);
  const album = { kind: 'album', parentId: 'abc', targetId: A.uid, authorUid: A.uid, text: 'One', reason: 'spam', createdAt: 9 };
  await assertSucceeds(setDoc(mine('album_abc_' + A.uid), album));
  await assertSucceeds(getDoc(mine('album_abc_' + A.uid)));
  await assertSucceeds(setDoc(mine('release_r1_c1'), { kind: 'release', parentId: 'r1', targetId: 'c1', authorUid: A.uid, text: 'Hi', reason: 'abuse', createdAt: 9 }));
  // Not other people's reports; not signed out.
  await assertFails(getDoc(doc(as(A), 'profiles', B.uid, 'reports', 'album_abc_' + A.uid)));
  await assertFails(setDoc(doc(as(A), 'profiles', B.uid, 'reports', 'x1'), album));
  // Reporting twice, editing or withdrawing a report: refused.
  await assertFails(setDoc(mine('album_abc_' + A.uid), { ...album, reason: 'other' }));
  await assertFails(deleteDoc(mine('album_abc_' + A.uid)));
  // Must be well formed and point at something real.
  await assertFails(setDoc(mine('missing'), { ...album, targetId: 'nobody' }));
  await assertFails(setDoc(mine('r2'), { ...album, reason: 'dislike' }));
  await assertFails(setDoc(mine('r3'), { ...album, kind: 'post' }));
  await assertFails(setDoc(mine('r4'), { ...album, extra: 1 }));
  await assertFails(setDoc(mine('r5'), { ...album, text: 'x'.repeat(1001) }));
});

test('reports: drops and messages in your corners, and people', async () => {
  await env.withSecurityRulesDisabled(async ctx => {
    const f = ctx.firestore();
    await setDoc(doc(f, 'corners', 'cn'), { name: 'The Basement', ownerUid: A.uid, memberUids: [A.uid, B.uid], lastActivityAt: 1 });
    await setDoc(doc(f, 'corners', 'cn', 'posts', 'p1'), { cornerId: 'cn', uid: A.uid, username: 'alice_b', text: 'hi', kind: 'text', reactions: {}, createdAt: 1 });
    await setDoc(doc(f, 'profiles', A.uid), { uid: A.uid, username: 'alice_b', genres: [], createdAt: 1 });
  });
  const C = { uid: 'carol', phone: '+15550000003' };
  const mine = (u, k) => doc(as(u), 'profiles', u.uid, 'reports', k);
  const post = { kind: 'post', parentId: 'cn', targetId: 'p1', authorUid: A.uid, text: 'hi', reason: 'abuse', createdAt: 9 };
  const user = { kind: 'user', parentId: A.uid, targetId: A.uid, authorUid: A.uid, text: '@alice_b', reason: 'spam', createdAt: 9 };
  // A member reports a message; a person outside the corner can't (they can't see it); nor can the author.
  await assertSucceeds(setDoc(mine(B, 'post_cn_p1'), post));
  await assertFails(setDoc(mine(C, 'post_cn_p1'), post));
  await assertFails(setDoc(mine(A, 'post_cn_p1'), post));
  await assertFails(setDoc(mine(B, 'post_cn_nope'), { ...post, targetId: 'nope' }));
  // A person can be reported by anyone else, once, and not yourself.
  await assertSucceeds(setDoc(mine(B, 'user_a'), user));
  await assertSucceeds(setDoc(mine(C, 'user_a'), user));
  await assertFails(setDoc(mine(A, 'user_a'), user));
  await assertFails(setDoc(mine(B, 'user_a'), { ...user, reason: 'other' }));
  // The ids have to describe the same person, and the person has to exist.
  await assertFails(setDoc(mine(C, 'user_x1'), { ...user, parentId: B.uid }));
  await assertFails(setDoc(mine(C, 'user_x2'), { ...user, authorUid: B.uid, targetId: A.uid }));
  await assertFails(setDoc(mine(C, 'user_x3'), { ...user, parentId: 'ghost', targetId: 'ghost', authorUid: 'ghost' }));
});

test('blocking: private list of people you blocked; not yourself; can unblock', async () => {
  const mine = (u, who) => doc(as(u), 'profiles', u.uid, 'blocked', who);
  await assertSucceeds(setDoc(mine(A, B.uid), { createdAt: 1 }));
  await assertSucceeds(getDoc(mine(A, B.uid)));
  // The blocked person can't see it (or that they were blocked); nobody can write to your list.
  await assertFails(getDoc(doc(as(B), 'profiles', A.uid, 'blocked', B.uid)));
  await assertFails(getDocs(collection(as(B), 'profiles', A.uid, 'blocked')));
  await assertFails(setDoc(doc(as(B), 'profiles', A.uid, 'blocked', 'someone'), { createdAt: 1 }));
  await assertFails(setDoc(doc(env.unauthenticatedContext().firestore(), 'profiles', A.uid, 'blocked', 'x1'), { createdAt: 1 }));
  // Not yourself, only the one field, and a real id.
  await assertFails(setDoc(mine(A, A.uid), { createdAt: 1 }));
  await assertFails(setDoc(mine(A, 'carol'), { createdAt: 1, note: 'x' }));
  await assertFails(setDoc(mine(A, 'carol'), {}));
  await assertFails(setDoc(mine(A, 'bad id!'), { createdAt: 1 }));
  // Blocking again is an update (refused, nothing to change); unblocking is a delete.
  await assertFails(setDoc(mine(A, B.uid), { createdAt: 2 }));
  await assertSucceeds(deleteDoc(mine(A, B.uid)));
  await assertSucceeds(setDoc(mine(A, B.uid), { createdAt: 3 }));
});

test('taste game: your ranking is private; one doc; merges; can start over', async () => {
  const picks = u => doc(as(u), 'profiles', A.uid, 'taste', 'picks');
  await assertSucceeds(setDoc(picks(A), { picks: { x: [1016, 1, 0], y: [984, 0, 1] }, updatedAt: 1 }));
  await assertSucceeds(setDoc(picks(A), { picks: { x: [1030, 2, 0] }, updatedAt: 2 }, { merge: true }));
  const snap = await assertSucceeds(getDoc(picks(A)));
  assert.deepEqual(snap.data().picks, { x: [1030, 2, 0], y: [984, 0, 1] });
  // Nobody else can read or change it, signed in or not.
  await assertFails(getDoc(picks(B)));
  await assertFails(setDoc(picks(B), { picks: {}, updatedAt: 1 }));
  await assertFails(getDoc(doc(env.unauthenticatedContext().firestore(), 'profiles', A.uid, 'taste', 'picks')));
  // Only the one doc, only these fields, picks must be a map.
  await assertFails(setDoc(doc(as(A), 'profiles', A.uid, 'taste', 'other'), { picks: {}, updatedAt: 1 }));
  await assertFails(setDoc(picks(A), { picks: {}, updatedAt: 1, extra: true }));
  await assertFails(setDoc(picks(A), { picks: 'lots', updatedAt: 1 }));
  await assertSucceeds(deleteDoc(picks(A)));
});

test('taste game: "that\'s not me" lists are saved with the picks, add and remove one name at a time, and stay small', async () => {
  const picks = u => doc(as(u), 'profiles', A.uid, 'taste', 'picks');
  await assertSucceeds(setDoc(picks(A), { picks: { x: [1016, 1, 0] }, updatedAt: 1 }));
  await assertSucceeds(setDoc(picks(A), { hidden: { genres: arrayUnion('Post-Punk') }, updatedAt: 2 }, { merge: true }));
  await assertSucceeds(setDoc(picks(A), { hidden: { genres: arrayUnion('Folk'), eras: arrayUnion('1990s') }, updatedAt: 3 }, { merge: true }));
  let data = (await assertSucceeds(getDoc(picks(A)))).data();
  assert.deepEqual(data.hidden.genres.sort(), ['Folk', 'Post-Punk']);
  assert.deepEqual(data.hidden.eras, ['1990s']);
  assert.deepEqual(data.picks, { x: [1016, 1, 0] });   // the ranking is untouched
  await assertSucceeds(setDoc(picks(A), { hidden: { genres: arrayRemove('Folk') }, updatedAt: 4 }, { merge: true }));
  data = (await assertSucceeds(getDoc(picks(A)))).data();
  assert.deepEqual(data.hidden.genres, ['Post-Punk']);
  // A pick afterwards keeps them.
  await assertSucceeds(setDoc(picks(A), { picks: { x: [1030, 2, 0] }, updatedAt: 5 }, { merge: true }));
  assert.deepEqual((await assertSucceeds(getDoc(picks(A)))).data().hidden.eras, ['1990s']);
  // Albums dismissed from the suggestions go in the same place, up to 300.
  await assertSucceeds(setDoc(picks(A), { hidden: { albums: arrayUnion('album-1') }, updatedAt: 5 }, { merge: true }));
  await assertSucceeds(setDoc(picks(A), { hidden: { albums: Array.from({ length: 300 }, (_, i) => `a${i}`) }, updatedAt: 5 }, { merge: true }));
  await assertFails(setDoc(picks(A), { hidden: { albums: Array.from({ length: 301 }, (_, i) => `a${i}`) }, updatedAt: 5 }, { merge: true }));
  // Only these five lists, as lists, at most 100 names each (300 albums); nobody else can write them.
  await assertFails(setDoc(picks(A), { hidden: { moods: ['sad'] }, updatedAt: 6 }, { merge: true }));
  await assertFails(setDoc(picks(A), { hidden: { genres: 'Folk' }, updatedAt: 6 }, { merge: true }));
  await assertFails(setDoc(picks(A), { hidden: { genres: Array.from({ length: 101 }, (_, i) => `g${i}`) }, updatedAt: 6 }, { merge: true }));
  await assertFails(setDoc(picks(B), { hidden: { genres: ['Folk'] }, updatedAt: 1 }, { merge: true }));
  // Starting over clears them too.
  await assertSucceeds(deleteDoc(picks(A)));
  assert.equal((await assertSucceeds(getDoc(picks(A)))).exists(), false);
});
