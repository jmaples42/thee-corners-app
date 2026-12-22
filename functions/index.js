const { onCall, HttpsError } = require('firebase-functions/v2/https');
const { onSchedule } = require('firebase-functions/v2/scheduler');
const { onDocumentCreated, onDocumentDeleted } = require('firebase-functions/v2/firestore');
const { initializeApp } = require('firebase-admin/app');
const { getAuth } = require('firebase-admin/auth');
const { getFirestore } = require('firebase-admin/firestore');
const { deleteUserData } = require('./deleteUserData');
const { runTrends } = require('./trends');
const saves = require('./saves');

initializeApp();

/**
 * deleteMyData({ mode: 'content' | 'account' }) — deletes the signed-in caller's own data, never anyone
 * else's: the uid comes from their sign-in, not from the request. See deleteUserData.js for what each mode removes.
 */
exports.deleteMyData = onCall({ timeoutSeconds: 540, memory: '512MiB', maxInstances: 5 }, async request => {
  if (!request.auth) throw new HttpsError('unauthenticated', 'Sign in first.');
  const mode = request.data && request.data.mode;
  if (mode !== 'content' && mode !== 'account') throw new HttpsError('invalid-argument', 'mode must be content or account.');
  try {
    const result = await deleteUserData({ db: getFirestore(), auth: getAuth(), uid: request.auth.uid, mode });
    return { ok: true, ...result };
  } catch (e) {
    console.error('deleteMyData failed', mode, e);
    throw new HttpsError('internal', 'Something went wrong. Nothing more was lost; try again.');
  }
});

/**
 * Every hour: what's trending across Corners this week (see trends.js and trendsCore.js for what
 * counts and what is never shown).
 */
exports.computeTrends = onSchedule({ schedule: 'every 60 minutes', timeoutSeconds: 300, memory: '512MiB' }, async () => {
  const { counts } = await runTrends(getFirestore());
  console.log('trends updated', counts);
});

/**
 * My Saves (see saves.js): a new save gets its public copy (drops and releases only, and a private
 * Corner's drop without a name) and the author an anonymous "Someone saved your drop".
 */
exports.onSaveCreated = onDocumentCreated('profiles/{uid}/saves/{saveId}', async event => {
  if (!event.data) return;
  const result = await saves.onSaveCreated(getFirestore(), event.params.uid, event.params.saveId, event.data.data());
  console.log('save added', event.params.saveId.slice(0, 2), result);
});

exports.onSaveDeleted = onDocumentDeleted('profiles/{uid}/saves/{saveId}', async event => {
  await saves.onSaveDeleted(getFirestore(), event.params.uid, event.params.saveId);
});

// A deleted drop or take leaves everyone's saves.
exports.onPostDeleted = onDocumentDeleted('corners/{cornerId}/posts/{postId}', async event => {
  const author = event.data ? event.data.get('uid') : null;
  const n = await saves.removeSavesOfPost(getFirestore(), event.params.cornerId, event.params.postId, author);
  if (n) console.log('post deleted; saves removed', n);
});

/**
 * saveCredits({ uid }): on someone's profile, the names on drops they saved from private Corners that the
 * caller is also in. Nobody else gets them.
 */
exports.saveCredits = onCall({ maxInstances: 10 }, async request => {
  if (!request.auth) throw new HttpsError('unauthenticated', 'Sign in first.');
  const owner = request.data && request.data.uid;
  if (typeof owner !== 'string' || !owner || owner.length > 128) throw new HttpsError('invalid-argument', 'uid required.');
  return { credits: await saves.saveCredits(getFirestore(), request.auth.uid, owner) };
});
