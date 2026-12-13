#!/usr/bin/env node
/**
 * Publishes scripts/catalog/artists.json to Firestore as artists/{spotifyId} (read by the app, written
 * only from here with the admin key, like catalog/).
 *
 *   npm run catalog:artists:publish -- --dry     # say what would happen, write nothing
 *   npm run catalog:artists:publish              # write every artist (set, not merge)
 *   npm run catalog:artists:publish -- --prune   # ...and delete artists no longer in artists.json
 *
 * Needs service-account.json in the repo root (gitignored). Run `npm run catalog:artists` first after
 * the album catalog changes, so each artist's albumIds are current.
 */
const fs = require('fs');
const path = require('path');
const admin = require('firebase-admin');

const DRY = process.argv.includes('--dry');
const PRUNE = process.argv.includes('--prune');

const artists = JSON.parse(fs.readFileSync(path.join(__dirname, 'artists.json'), 'utf8'));
const serviceAccount = JSON.parse(fs.readFileSync(path.join(__dirname, '../../service-account.json'), 'utf8'));
admin.initializeApp({ credential: admin.credential.cert(serviceAccount) });
const db = admin.firestore();

async function main() {
  const col = db.collection('artists');
  console.log(`${artists.length} artists to publish${DRY ? ' (dry run)' : ''}`);
  const doc = a => {
    const { id, ...rest } = a;
    const clean = {};
    for (const [k, v] of Object.entries(rest)) if (v !== null && v !== undefined) clean[k] = v;
    return { ...clean, updatedAt: Date.now() };
  };
  if (!DRY) {
    for (let i = 0; i < artists.length; i += 400) {
      const batch = db.batch();
      for (const a of artists.slice(i, i + 400)) batch.set(col.doc(a.id), doc(a));
      await batch.commit();
      console.log(`  wrote ${Math.min(i + 400, artists.length)}/${artists.length}`);
    }
  }
  const keep = new Set(artists.map(a => a.id));
  const stale = (await col.select().get()).docs.map(d => d.id).filter(id => !keep.has(id));
  if (stale.length) {
    if (PRUNE && !DRY) {
      for (let i = 0; i < stale.length; i += 400) {
        const batch = db.batch();
        stale.slice(i, i + 400).forEach(id => batch.delete(col.doc(id)));
        await batch.commit();
      }
      console.log(`Pruned ${stale.length} stale docs.`);
    } else {
      console.log(`${stale.length} docs in Firestore are not in artists.json (run with --prune to delete).`);
    }
  }
  console.log('Done.');
}

main().catch(e => { console.error(e); process.exit(1); });
