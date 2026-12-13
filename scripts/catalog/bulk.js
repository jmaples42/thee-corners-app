#!/usr/bin/env node
/**
 * Bulk-adds albums from a CSV (Artist, Title, Release Date, Genres) to the catalog, matching each to
 * MusicBrainz (exact ids, Cover Art Archive covers). Built for the Rate Your Music top 10,000, but any
 * CSV with those columns works (header names are matched loosely: "Title"/"Album", "Release Date"/"Date").
 *
 *   npm run catalog:bulk -- file.csv --sample 50     # try 50 random albums: match and report, add nothing
 *   npm run catalog:bulk -- file.csv                 # match everything (resumable) and write bulk-review.csv
 *   npm run catalog:bulk -- file.csv --add           # ...and add the clean matches to the catalog files
 *   npm run catalog:bulk -- file.csv --add --limit 500   # only the first 500 rows (testing)
 *   add --retry-review to look the review ones up again; --review chartmetric-review.csv writes the review list there
 *
 * What it adds: albums that matched cleanly (same title and artist, MusicBrainz score 80+), are studio
 * albums, EPs or live albums (compilations, remixes and DJ mixes are left out), and have a cover (Cover
 * Art Archive, else a Deezer match). Everything else is written to bulk-review.csv with the reason and
 * MusicBrainz's nearest results, to look at by hand. Only artist, title, release date and genres are
 * kept: no ranks or ratings.
 *
 * Matches are cached in .bulk-cache.json, so it can be stopped (Ctrl+C) and resumed, and an --add run
 * after a report-only run costs nothing. About 1.3 requests a second is MusicBrainz's limit, so 10,000
 * albums take around 4-5 hours. Nothing is published: run `npm run catalog:publish` when it looks right.
 */
const fs = require('fs');
const path = require('path');
const importer = require('./importer');
const editor = require('./editor');
const { readJson, writeJson } = require('./lib');

const args = process.argv.slice(2);
const FILE = args.find(a => !a.startsWith('--') && /\.csv$/i.test(a));
const flag = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; };
const ADD = args.includes('--add');
const RETRY_REVIEW = args.includes('--retry-review');   // look the 'no clean match' review ones up again (after the matching improves)
const LIMIT = Number(flag('--limit', 0)) || 0;
const SAMPLE = Number(flag('--sample', 0)) || 0;
const CACHE = path.join(__dirname, '.bulk-cache.json');
const REVIEW = flag('--review') ? path.resolve(flag('--review')) : path.join(__dirname, 'bulk-review.csv');   // --review other.csv keeps another list's review file
const WORKERS = 4;

// ── CSV ─────────────────────────────────────────────────────────────────────────────────────
function parseCsv(text) {
  const rows = []; let row = [], cell = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += c; }
    else if (c === '"') q = true;
    else if (c === ',') { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(cell); cell = ''; if (row.some(x => x.trim())) rows.push(row); row = []; }
    else cell += c;
  }
  if (cell || row.length) { row.push(cell); if (row.some(x => x.trim())) rows.push(row); }
  return rows;
}
const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
// "15 March 2015" -> 2015-03-15, "March 2015" -> 2015-03, "2015" -> 2015, anything else -> null.
function isoDate(s) {
  s = String(s || '').trim();
  let m = s.match(/^(\d{1,2})\s+([A-Za-z]+)\s+(\d{4})$/);
  if (m && MONTHS.includes(m[2].toLowerCase())) return `${m[3]}-${String(MONTHS.indexOf(m[2].toLowerCase()) + 1).padStart(2, '0')}-${m[1].padStart(2, '0')}`;
  m = s.match(/^([A-Za-z]+)\s+(\d{4})$/);
  if (m && MONTHS.includes(m[1].toLowerCase())) return `${m[2]}-${String(MONTHS.indexOf(m[1].toLowerCase()) + 1).padStart(2, '0')}`;
  m = s.match(/^(\d{4})$/);
  return m ? m[1] : null;
}
function readEntries(file) {
  const [head, ...body] = parseCsv(fs.readFileSync(file, 'utf8').replace(/^﻿/, ''));
  const col = (...names) => head.findIndex(h => names.includes(h.trim().toLowerCase()));
  const iT = col('title', 'album', 'album name'), iA = col('artist', 'artist name'), iD = col('release date', 'date', 'year'), iG = col('genres', 'genre');
  if (iT < 0 || iA < 0) throw new Error('Need Artist and Title (or Album) columns. Found: ' + head.join(', '));
  return body.map((r, n) => ({
    n: n + 1,
    artist: (r[iA] || '').trim(), title: (r[iT] || '').trim(),
    date: iD >= 0 ? isoDate(r[iD]) : null,
    genres: iG >= 0 ? (r[iG] || '').split(',').map(x => x.trim()).filter(Boolean) : [],
  })).filter(e => e.artist && e.title);
}

// ── Matching ────────────────────────────────────────────────────────────────────────────────
// "Hailu Mergia / ኃይሉ መርጊያ / Walias Band" -> search on the first name only.
const first = s => s.split(' / ')[0].trim();
const esc = s => s.replace(/([+\-&|!(){}\[\]^"~*?:\\/])/g, '\\$1');
const credit = g => (g['artist-credit'] || []).map(x => (x.name || (x.artist && x.artist.name) || '') + (x.joinphrase || '')).join('').trim();
const BAD_TYPE = /Compilation|Remix|DJ-mix/;
const GOOD_PRIMARY = /^(Album|EP)\b/;

async function search(entry, withDate, title = first(entry.title)) {
  const y = entry.date ? Number(entry.date.slice(0, 4)) : 0;
  const q = `releasegroup:(${esc(title)}) AND artist:(${esc(first(entry.artist))})`
    + (withDate && y ? ` AND firstreleasedate:[${y - 1} TO ${y + 1}]` : '');
  const j = await editor.getJson('https://musicbrainz.org/ws/2/release-group?fmt=json&limit=6&query=' + encodeURIComponent(q));
  return (j['release-groups'] || []).map(g => ({
    mbid: g.id, title: g.title, artist: credit(g),
    year: g['first-release-date'] ? Number(String(g['first-release-date']).slice(0, 4)) || null : null,
    type: [g['primary-type'], ...(g['secondary-types'] || [])].filter(Boolean).join(' + '),
    score: g.score || 0,
  }));
}

// A looser test for the same album: titles equal once punctuation, "Vol."/"No."/"Op." and slashes are
// ignored, and the artist's surname is in MusicBrainz's credit (classical records credit the performers
// and conductor, "Mahler; James King, … Bernstein", where the list says "Gustav Mahler").
const words = s => importer.fold(s).split(/[^a-z0-9]+/).filter(Boolean);
const titleWords = s => words(s.replace(/\s*[([][^)\]]*[)\]]/g, '')).filter(w => !['vol', 'volume', 'no', 'op', 'the', 'a', 'an'].includes(w)).join(' ');
const surname = s => { const w = words(first(s)); return w[w.length - 1] || ''; };
const looselySame = (c, probe) => {
  const t = titleWords(probe.title);
  return !!t && titleWords(c.title) === t && surname(probe.artist).length >= 3 && words(c.artist).includes(surname(probe.artist));
};

// A title with " / " in it is either two languages ("Otokotachi no wakare / 男達の別れ") or part of the
// name ("Either / Or", "Africa / Brass"); we can't tell which, so try it whole, in MusicBrainz's usual
// spacing ("Either/Or"), and as its first part.
const titleVariants = t => [...new Set([t.trim(), t.replace(/ \/ /g, '/'), first(t)])];

async function matchOne(entry, knownIds) {
  const probe = { title: first(entry.title), artist: first(entry.artist) };
  const probes = titleVariants(entry.title).map(title => ({ title, artist: probe.artist }));
  const hasSlash = / \/ /.test(entry.title);
  let cands = await search(entry, true);
  const exact = cs => cs.filter(c => probes.some(p => importer.sameAlbum(c, p)) && c.score >= 80);
  if (!exact(cands).length) cands = cands.concat(await search(entry, false));
  if (hasSlash && !exact(cands).length) cands = cands.concat(await search(entry, true, entry.title.trim()));
  let same = exact(cands);
  let loose = false;
  if (!same.length) { same = cands.filter(c => probes.some(p => looselySame(c, p)) && c.score >= 70); loose = same.length > 0; }
  const near = cands.slice(0, 3).map(c => `${c.artist} — ${c.title} (${c.year || '?'}, ${c.type}) ${c.mbid}`).join(' | ');
  if (!same.length) return { status: 'review', reason: 'no clean match', near };
  const wanted = same.filter(c => GOOD_PRIMARY.test(c.type || 'Album') && !BAD_TYPE.test(c.type));
  if (!wanted.length) return { status: 'review', reason: `only ${same[0].type || 'other types'} found (not an album, EP or live album)`, near };
  const y = entry.date ? Number(entry.date.slice(0, 4)) : 0;
  wanted.sort((a, b) => (y ? Math.abs((a.year || 9999) - y) - Math.abs((b.year || 9999) - y) : 0) || (a.year || 9999) - (b.year || 9999));
  for (const c of wanted) {
    if (knownIds.has(c.mbid)) return { status: 'already', mbid: c.mbid };
  }
  const best = wanted[0];
  // Hold back matches that are probably a different recording or release: MusicBrainz dates the album
  // well after the list does (a later recording, a soundtrack of the same name), or a title with " / "
  // was only matched on its first half.
  if (y && best.year && best.year - y > 2)
    return { status: 'review', reason: `MusicBrainz dates this ${best.year}, the list says ${y}: possibly a different recording or release`, near: `${best.artist} — ${best.title} (${best.year}, ${best.type}) ${best.mbid}` };
  if (loose && hasSlash)
    return { status: 'review', reason: 'title contains " / " and was only matched loosely', near: `${best.artist} — ${best.title} (${best.year || '?'}, ${best.type}) ${best.mbid}` };
  const caa = `https://coverartarchive.org/release-group/${best.mbid}/front-500`;
  let cover = null, coverSource = null;
  if (await editor.exists(caa)) { cover = caa; coverSource = 'caa'; }
  else {
    try {
      const d = await editor.getJson('https://api.deezer.com/search/album?limit=10&q=' + encodeURIComponent(`artist:"${probe.artist}" album:"${probe.title}"`));
      const hit = (d.data || []).find(x => importer.sameAlbum({ title: x.title, artist: (x.artist && x.artist.name) || '' }, probe) && x.cover_big && !x.cover_big.includes('/cover//'));
      if (hit) { cover = hit.cover_big; coverSource = 'deezer'; }
    } catch { /* best effort */ }
  }
  if (!cover) return { status: 'review', reason: 'matched but no cover anywhere', near: `${best.artist} — ${best.title} (${best.year || '?'}, ${best.type}) ${best.mbid}` };
  // A loose match keeps the list's own names (MusicBrainz's credit may be a conductor and orchestra).
  return { status: 'match', mbid: best.mbid, title: loose ? probe.title : best.title, artist: loose ? probe.artist : best.artist, year: best.year || (y || null), cover, coverSource, loose };
}

// ── Run ─────────────────────────────────────────────────────────────────────────────────────
function mulberry32(a) { return () => { a |= 0; a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const csvCell = v => `"${String(v ?? '').replace(/"/g, '""')}"`;

async function main() {
  if (!FILE) { console.error('Usage: npm run catalog:bulk -- file.csv [--sample N] [--limit N] [--add]'); process.exit(1); }
  let entries = readEntries(FILE);
  if (LIMIT) entries = entries.slice(0, LIMIT);
  const known = editor.base();
  const knownIds = new Set(known.map(r => r.id));
  // Same album already in the catalog under the same name: no need to look it up.
  const pending = entries.filter(e => !known.some(k => importer.sameAlbum(k, { title: first(e.title), artist: first(e.artist) })));
  console.log(`${entries.length} rows in the file; ${entries.length - pending.length} already in the catalog by name.`);
  let todo = pending;
  if (SAMPLE) { const rnd = mulberry32(42); todo = [...pending].sort(() => rnd() - 0.5).slice(0, SAMPLE); }

  const cache = readJson(CACHE, {});
  const key = e => `${e.artist}|${e.title}`;
  let queue = todo.filter(e => !cache[key(e)] || cache[key(e)].status === 'error' || (RETRY_REVIEW && cache[key(e)].status === 'review' && cache[key(e)].reason === 'no clean match'));
  console.log(`${todo.length - queue.length} already looked up (cache); looking up ${queue.length}.`);

  const t0 = Date.now(); let done = 0, flushed = 0;
  const save = () => writeJson(CACHE, cache);
  process.on('SIGINT', () => { save(); console.log('\nStopped; progress saved. Run the same command to resume.'); process.exit(0); });
  async function worker() {
    for (;;) {
      const e = queue.shift(); if (!e) return;
      try { cache[key(e)] = { ...(await matchOne(e, knownIds)), entry: e }; }
      catch (err) { cache[key(e)] = { status: 'error', reason: String(err.message || err), entry: e }; }
      done++;
      if (done % 25 === 0) { save(); const s = (Date.now() - t0) / 1000; console.log(`  ${done}/${done + queue.length} (${(s / done).toFixed(1)} s each, about ${Math.round((queue.length * s / done) / 60)} min left)`); }
      if (ADD && ++flushed >= 200) { flushed = 0; addMatches(); }
    }
  }
  // MusicBrainz sometimes refuses for a while: look at the errors again, up to twice more.
  for (let pass = 0; pass < 3; pass++) {
    await Promise.all(Array.from({ length: WORKERS }, worker));
    save();
    queue = todo.filter(e => cache[key(e)] && cache[key(e)].status === 'error');
    if (!queue.length) break;
    console.log(`  ${queue.length} lookups failed (MusicBrainz busy); waiting a minute, then trying them again.`);
    await new Promise(r => setTimeout(r, 60000));
  }

  const results = todo.map(e => cache[key(e)]).filter(Boolean);
  const count = s => results.filter(r => r.status === s).length;
  const secs = (Date.now() - t0) / 1000;
  console.log(`\nOf ${results.length}: ${count('match')} clean matches, ${count('already')} already in the catalog (other name), ${count('review')} to review, ${count('error')} errors.`
    + (done ? ` ${(secs / done).toFixed(1)} s per album.` : ''));
  const reasons = {};
  results.filter(r => r.status === 'review').forEach(r => { const k = r.reason.replace(/^only .* found/, 'only non-albums found'); reasons[k] = (reasons[k] || 0) + 1; });
  if (Object.keys(reasons).length) console.log('Review reasons:', reasons);

  if (ADD) addMatches();
  const rev = results.filter(r => r.status === 'review' || r.status === 'error');
  fs.writeFileSync(REVIEW, ['Artist,Title,Release date,Reason,MusicBrainz nearest', ...rev.map(r => [r.entry.artist, r.entry.title, r.entry.date, r.reason, r.near].map(csvCell).join(','))].join('\n') + '\n');
  console.log(`${rev.length} albums to look at: ${path.relative(process.cwd(), REVIEW)}`);
  if (!ADD && count('match')) console.log('Nothing added. Re-run with --add to add the clean matches.');

  function addMatches() {
    const fresh = Object.values(cache).filter(r => r.status === 'match' && !r.added && todo.some(e => key(e) === key(r.entry)));
    if (!fresh.length) return;
    fresh.sort((a, b) => a.entry.n - b.entry.n);
    const { added, skipped } = editor.addMany(fresh.map(r => ({ title: r.title, artist: r.artist, year: r.year, mbid: r.mbid, cover: r.cover, coverSource: r.coverSource, genres: r.entry.genres, releaseDate: r.entry.date })));
    for (const r of fresh) r.added = true;
    editor.rebuildFiles(editor.overrides());
    save();
    console.log(`  added ${added} to the catalog files${skipped.length ? ` (${skipped.length} skipped: ${skipped[0]})` : ''}`);
  }
}

if (require.main === module) main().then(() => process.exit(0), e => { console.error(e); process.exit(1); });
module.exports = { readEntries, first };
