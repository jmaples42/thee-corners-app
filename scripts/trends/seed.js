/**
 * Uploads scripts/trends/seed.json to trendSeeds/current (which the app can't read; only the
 * computeTrends job does), then recounts trends right away instead of waiting for the hourly run.
 *
 *   npm run trends:seed            upload the samples and recount now
 *   npm run trends:seed -- --clear remove all samples and recount now
 *
 * Needs service-account.json in the repo root. The recount reads every Corner's posts from the
 * past week (the same work the hourly job does) and writes the results.
 */
const fs = require('fs');
const path = require('path');
const admin = require('firebase-admin');
const { runTrends } = require('../../functions/trends');

const key = path.join(__dirname, '../../service-account.json');
if (!fs.existsSync(key)) { console.error('service-account.json is missing from the repo root.'); process.exit(1); }
admin.initializeApp({ credential: admin.credential.cert(JSON.parse(fs.readFileSync(key, 'utf8'))) });
const db = admin.firestore();

(async () => {
  const ref = db.doc('trendSeeds/current');
  if (process.argv.includes('--clear')) {
    await ref.delete();
    console.log('Samples removed.');
  } else {
    const { _about, ...seed } = JSON.parse(fs.readFileSync(path.join(__dirname, 'seed.json'), 'utf8'));
    await ref.set({ ...seed, updatedAt: Date.now() });
    console.log(`Samples uploaded: ${(seed.artists || []).length} artists, ${(seed.albums || []).length} albums, ${(seed.topics || []).length} topics, ${(seed.sounds || []).length} sounds, ${(seed.hotTakes || []).length} hot takes.`);
  }
  const { counts } = await runTrends(db);
  const t = (await db.doc('trends/current').get()).data();
  console.log('Recounted.', counts);
  console.log('Artists:', t.artists.map(a => `${a.name} (${a.corners})`).join(', ') || 'none');
  console.log('Topics:', (t.topics || []).map(a => `${a.name} (${a.corners})`).join(', ') || 'none');
  console.log('Hot takes:', (t.publicTakes || []).length, `(${(t.publicTakes || []).filter(x => x.postId.startsWith('sample-')).length} samples)`);
  process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
