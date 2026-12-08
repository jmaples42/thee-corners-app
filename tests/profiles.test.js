// Run with: npm run test:rules   (needs Java; starts the Firestore emulator)
// Compiles src/firebase/profiles.ts and runs its real functions against the emulator under the
// real firestore.rules, so the client code and the rules are checked together.
const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');
const { initializeTestEnvironment, assertSucceeds, assertFails } = require('@firebase/rules-unit-testing');
const { doc, getDoc, setDoc, updateDoc, deleteDoc } = require('firebase/firestore');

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
