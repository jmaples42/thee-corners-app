#!/usr/bin/env node
/**
 * Looks up each album's record label on MusicBrainz and saves it to labels.json ({ id: label|null }).
 *
 *   npm run catalog:labels            # only albums not looked up yet
 *   npm run catalog:labels -- --fresh # look everything up again
 *
 * One request per album (about 1.3 s each, MusicBrainz's limit is 1/s), so 500 albums take ~11
 * minutes the first time; later runs only do new albums. The label is the one on the album's
 * earliest dated release that names one ("[no label]" and "[data not provided]" don't count).
 * labels.json is merged into albums.json by build.js and the editor; a label fixed by hand in
 * the editor (overrides.json) wins over it.
 */
const { FILES, readJson, writeJson, baseRows } = require('./lib');
const path = require('path');
const LABELS = path.join(__dirname, 'labels.json');
const UA = 'CornersCatalogBuilder/0.1 (album catalog; labels)';
const FRESH = process.argv.includes('--fresh');

const sleep = ms => new Promise(r => setTimeout(r, ms));
const JUNK = /^\[.*\]$/;   // "[no label]", "[data not provided]"

async function labelFor(mbid) {
  for (let attempt = 0; attempt < 5; attempt++) {
    const res = await fetch(`https://musicbrainz.org/ws/2/release?release-group=${mbid}&inc=labels&limit=100&fmt=json`, { headers: { 'User-Agent': UA } });
    if (res.status === 503 || res.status === 429) { await sleep(3000 * (attempt + 1)); continue; }
    if (!res.ok) throw new Error(`${res.status}`);
    const j = await res.json();
    const releases = (j.releases || [])
      .map(r => ({ date: r.date || '9999', names: (r['label-info'] || []).map(li => li.label && li.label.name).filter(n => n && !JUNK.test(n)) }))
      .filter(r => r.names.length)
      .sort((a, b) => a.date.localeCompare(b.date));
    return releases.length ? releases[0].names[0] : null;
  }
  throw new Error('MusicBrainz is busy');
}

async function main() {
  const labels = FRESH ? {} : readJson(LABELS, {});
  const todo = baseRows().filter(r => r.mbid && !(r.id in labels));
  console.log(`${todo.length} albums to look up (${Object.keys(labels).length} already done)`);
  let n = 0;
  for (const r of todo) {
    try { labels[r.id] = await labelFor(r.mbid); }
    catch (e) { console.warn(`  ${r.artist} — ${r.title}: ${e.message} (will retry next run)`); await sleep(1300); continue; }
    if (++n % 25 === 0) { writeJson(LABELS, labels); console.log(`  ${n}/${todo.length}`); }
    await sleep(1300);
  }
  writeJson(LABELS, labels);
  const found = Object.values(labels).filter(Boolean).length;
  console.log(`Done. ${found} of ${Object.keys(labels).length} albums have a label.`);
}
main().catch(e => { console.error(e); process.exit(1); });
