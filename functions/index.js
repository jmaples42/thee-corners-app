const { onCall, HttpsError } = require('firebase-functions/v2/https');
const { onSchedule } = require('firebase-functions/v2/scheduler');
const { initializeApp } = require('firebase-admin/app');
const { getAuth } = require('firebase-admin/auth');
const { getFirestore } = require('firebase-admin/firestore');
const { deleteUserData } = require('./deleteUserData');
const { runTrends } = require('./trends');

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
