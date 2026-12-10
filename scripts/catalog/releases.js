#!/usr/bin/env node
/**
 * Adds the weekly new releases (the ones on Discover) to the catalog, so every album that has
 * been a new release can be found, collected, reviewed and played with.
 *
 *   npm run catalog:releases                  # every release not yet in the catalog
 *   npm run catalog:releases -- --week 2026-11-20   # just that week
 *   npm run catalog:releases -- --dry         # match and report, add nothing
 *   npm run catalog:releases -- --publish     # ...and publish the catalog when done
 *
 * Reads the published releases from Firestore (LPs and EPs; singles and best-of albums are
 * left out), matches each to MusicBrainz the way the editor's "Import a list" does (exact ids and
 * Cover Art Archive covers), adds them to additions.json, looks up labels, rebuilds albums.json.
 * Without --publish nothing reaches the app: run `npm run catalog:publish` after a look at
 * `npm run catalog:edit` (filter: Added).
 *
 * An album MusicBrainz can't match cleanly is still added, by hand, from what Discover has (its
 * own cover and label), and listed at the end so it can be checked in the editor.
 * release-imports.json remembers which release became which catalog album, so a re-run skips
 * what is already there and costs nothing. Needs service-account.json (gitignored).
 */
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const admin = require('firebase-admin');
const importer = require('./importer');
const editor = require('./editor');
const { FILES, readJson, writeJson } = require('./lib');

const args = process.argv.slice(2);
const DRY = args.includes('--dry');
const PUBLISH = args.includes('--publish');
const weekIdx = args.indexOf('--week');
const WEEK = weekIdx >= 0 ? args[weekIdx + 1] : null;
const MAP = path.join(__dirname, 'release-imports.json');   // { releaseId: catalogAlbumId }

const exists = async url => { try { return (await fetch(url, { method: 'HEAD' })).status === 200; } catch { return false; } };

async function main() {
  const serviceAccount = JSON.parse(fs.readFileSync(path.join(__dirname, '../../service-account.json'), 'utf8'));
  admin.initializeApp({ credential: admin.credential.cert(serviceAccount) });
  const snap = await admin.firestore().collection('releases').get();
  const releases = snap.docs.map(d => ({ id: d.id, ...d.data() }))
    .filter(r => !r.bestOf && (r.format === 'LP' || r.format === 'EP') && (!WEEK || r.weekOf === WEEK))
    .sort((a, b) => (a.releaseDate || 0) - (b.releaseDate || 0));

  const imported = readJson(MAP, {});
  const known = editor.base();
  const todo = releases.filter(r => !imported[r.id]);
  // Already in the catalog under the same name (e.g. added by hand): remember it, don't match it.
  const todo2 = [];
  for (const r of todo) {
    const row = known.find(k => importer.sameAlbum(k, r));
    if (row) imported[r.id] = row.id; else todo2.push(r);
  }
  console.log(`${releases.length} releases${WEEK ? ` for ${WEEK}` : ''}; ${todo2.length} not in the catalog yet${DRY ? ' (dry run)' : ''}`);
  if (!todo2.length) { if (!DRY) writeJson(MAP, imported); return; }

  const items = [], byHand = [], skipped = [], links = {};
  for (const [i, r] of todo2.entries()) {
    const year = new Date(r.releaseDate).getUTCFullYear();
    const tag = `${i + 1}/${todo2.length} ${r.artist} — ${r.title}`;
    let m;
    try { m = await editor.matchEntry({ artist: r.artist, title: r.title }, year); }
    catch (e) { console.log(`  ${tag}: ${e.message}, adding by hand`); m = { candidates: [], deezer: null }; }
    const cands = m.candidates || [];
    const albumLike = c => /^(Album|EP)/.test(c.type || 'Album');
    const already = cands.find(c => c.confident && c.inCatalog);
    if (already) { imported[r.id] = already.mbid; console.log(`  ${tag}: already in the catalog`); continue; }
    const good = cands.find(c => c.confident && albumLike(c) && c.hasCover) || cands.find(c => c.confident && albumLike(c));
    if (good) {
      const cover = good.hasCover ? good.cover : (m.deezer || r.coverArtUrl);
      items.push({ title: good.title, artist: good.artist, year: good.year || year, mbid: good.mbid, cover, coverSource: good.hasCover ? 'caa' : 'deezer' });
      links[good.mbid] = r;
      imported[r.id] = good.mbid;
      console.log(`  ${tag}: matched${good.hasCover ? '' : ' (no exact cover: using ' + (m.deezer ? 'Deezer' : 'Discover') + "'s)"}`);
    } else {
      const cover = m.deezer || r.coverArtUrl;
      if (!cover) { skipped.push(`${r.artist} — ${r.title}: no cover anywhere`); continue; }
      items.push({ title: r.title, artist: r.artist, year, mbid: null, cover, coverSource: 'deezer' });
      links[`${r.artist}|${r.title}`] = r;
      byHand.push({ r, near: cands.filter(albumLike).slice(0, 2) });
      console.log(`  ${tag}: not matched, adding by hand`);
    }
  }

  if (DRY) { console.log(`\nWould add ${items.length}.`); return; }

  const { added, skipped: dupes } = editor.addMany(items);
  skipped.push(...dupes);
  // Which catalog id each by-hand album got (the editor makes it up from the name).
  const rows = editor.base();
  for (const [key, r] of Object.entries(links)) {
    if (key.includes('|')) {
      const [artist, title] = key.split('|');
      const row = rows.find(x => !x.mbid && x.artist === artist && x.title === title);
      if (row) imported[r.id] = row.id;
    }
  }
  writeJson(MAP, imported);

  // Labels: MusicBrainz for the matched ones, then Discover's own label for any it didn't have.
  console.log('\nLooking up labels…');
  execFileSync('node', [path.join(__dirname, 'labels.js')], { stdio: 'inherit' });
  const labels = readJson(FILES.labels, {});
  const label = r => r.label && String(r.label).trim();
  for (const r of todo2) {
    const id = imported[r.id];
    if (id && !labels[id] && label(r)) labels[id] = label(r);
  }
  writeJson(FILES.labels, labels);
  editor.rebuildFiles(editor.overrides());

  console.log(`\nAdded ${added} album${added === 1 ? '' : 's'} to the catalog files (not published yet).`);
  if (byHand.length) {
    console.log(`\nNot on MusicBrainz as named, added by hand (check these in the editor, filter "Added"):`);
    for (const { r, near } of byHand) {
      console.log(`  ${r.artist} — ${r.title}` + (near.length ? `   (MusicBrainz has: ${near.map(c => `${c.artist} — ${c.title} ${c.year || ''} ${c.mbid}`).join(' | ')})` : ''));
    }
  }
  for (const s of skipped) console.log(`  skipped: ${s}`);

  if (PUBLISH) {
    console.log('\nPublishing the catalog…');
    execFileSync('node', [path.join(__dirname, 'publish.js')], { stdio: 'inherit' });
  } else {
    console.log('\nWhen it looks right: npm run catalog:publish');
  }
}

main().then(() => process.exit(0), e => { console.error(e); process.exit(1); });
