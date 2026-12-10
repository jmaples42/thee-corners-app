#!/usr/bin/env node
/**
 * Publishes scripts/catalog/albums.json to Firestore as catalog/{id} (read by the app, written
 * only from here with the admin key, like releases).
 *
 *   npm run catalog:publish              # add and update (merge), never deletes
 *   npm run catalog:publish -- --prune   # also delete catalog docs that are no longer in albums.json
 *   npm run catalog:publish -- --dry     # say what would happen, write nothing
 *
 * Needs service-account.json in the repo root (gitignored), same as publish-releases.
 * Safe to re-run: docs are keyed by album id and written with merge, so a re-run after fixing
 * overrides.json (then `npm run catalog:build`) just updates the changed ones.
 */
const fs = require('fs');
const path = require('path');
const admin = require('firebase-admin');
const { buildBundle } = require('./bundle');

const DRY = process.argv.includes('--dry');
const PRUNE = process.argv.includes('--prune');

const all = JSON.parse(fs.readFileSync(path.join(__dirname, 'albums.json'), 'utf8'));
// Hidden albums are left out (and removed from Firestore by --prune).
const albums = all.filter(a => !a.hidden);
const serviceAccount = JSON.parse(fs.readFileSync(path.join(__dirname, '../../service-account.json'), 'utf8'));
admin.initializeApp({ credential: admin.credential.cert(serviceAccount) });
const db = admin.firestore();

async function main() {
  const col = db.collection('catalog');
  console.log(`${albums.length} albums to publish (${all.length - albums.length} hidden)${DRY ? ' (dry run)' : ''}`);

  // Firestore refuses undefined; drop empty fields so a removed cover is really removed.
  const doc = a => {
    const { id, ...rest } = a;
    const clean = {};
    for (const [k, v] of Object.entries(rest)) if (v !== null && v !== undefined) clean[k] = v;
    return { ...clean, updatedAt: Date.now() };
  };

  if (!DRY) {
    for (let i = 0; i < albums.length; i += 400) {
      const batch = db.batch();
      for (const a of albums.slice(i, i + 400)) {
        // set without merge so a cover removed from albums.json is removed in Firestore too.
        batch.set(col.doc(a.id), doc(a));
      }
      await batch.commit();
      console.log(`  wrote ${Math.min(i + 400, albums.length)}/${albums.length}`);
    }
  }

  // The whole catalog again as a few cached documents: what the app loads for search (see bundle.js).
  const bundle = buildBundle(albums);
  console.log(`Bundle: ${bundle.meta.count} albums in ${bundle.meta.chunks} documents, version ${bundle.meta.version}`);
  if (!DRY) {
    const col2 = db.collection('catalogBundle');
    // Chunks first, then meta, so the app never sees a version whose chunks aren't there yet.
    await Promise.all(bundle.chunks.map((json, i) => col2.doc(`c${i}`).set({ i, json })));
    const old = (await col2.select().get()).docs.map(d => d.id).filter(id => /^c\d+$/.test(id) && Number(id.slice(1)) >= bundle.meta.chunks);
    await col2.doc('meta').set({ ...bundle.meta, updatedAt: Date.now() });
    await Promise.all(old.map(id => col2.doc(id).delete()));
  }

  const keep = new Set(albums.map(a => a.id));
  const existing = (await col.select().get()).docs.map(d => d.id);
  const stale = existing.filter(id => !keep.has(id));
  if (stale.length) {
    if (PRUNE && !DRY) {
      for (let i = 0; i < stale.length; i += 400) {
        const batch = db.batch();
        stale.slice(i, i + 400).forEach(id => batch.delete(col.doc(id)));
        await batch.commit();
      }
      console.log(`Pruned ${stale.length} stale docs.`);
    } else {
      console.log(`${stale.length} docs in Firestore are not in albums.json (run with --prune to delete): ${stale.slice(0, 5).join(', ')}${stale.length > 5 ? '…' : ''}`);
    }
  }
  console.log('Done.');
}

main().catch(e => { console.error(e); process.exit(1); });
