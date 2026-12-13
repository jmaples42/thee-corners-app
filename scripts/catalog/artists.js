#!/usr/bin/env node
/**
 * Builds artists.json, Corners' artist catalog, from a Chartmetric "Artists Values" export (the top
 * 1,000 artists). Published to Firestore as artists/{spotifyId} by publish-artists.js.
 *
 *   npm run catalog:artists -- ~/Downloads/"Artists Values - ….csv"
 *   npm run catalog:artists:publish -- --dry
 *
 * Kept per artist: facts (name, Spotify ids, country/region, solo or group, genres, moods, activities,
 * current label, first and latest release, career stage, rank) and the ids of their albums in the
 * catalog. Left out: Chartmetric's streaming and social numbers (licensed, and stale within weeks),
 * audience age/gender, and pronouns.
 *
 * Cleaning: profiles with under 1,000 Spotify followers are dropped (spam, impostors, empty duplicates),
 * apart from the names in artists-fixes.json "keep". "exclude" there drops games, brands, streamers and
 * other non-artists; "rename" fixes names. Two rows with the same name keep the one with more followers.
 */
const fs = require('fs');
const path = require('path');
const { readJson, writeJson, FILES, BANNED_GENRES } = require('./lib');

const FILE = process.argv.slice(2).find(a => !a.startsWith('--'));
if (!FILE) { console.error('Usage: npm run catalog:artists -- <Chartmetric artists CSV>'); process.exit(1); }
const OUT = path.join(__dirname, 'artists.json');
const fixes = readJson(path.join(__dirname, 'artists-fixes.json'), { exclude: {}, keep: [], rename: {} });
const MIN_FOLLOWERS = 1000;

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

// Same as normalizeArtist in src/utils/adventure.ts, so names match the way the app matches them.
const norm = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/^the\s+/, '').replace(/[^a-z0-9]+/g, ' ').trim();
const CREDIT_SPLIT = /\s*(?:&|,|\bfeat\.?|\bft\.?|\bwith\b|\bx\b|\band\b|\/)\s*/i;
const list = s => String(s || '').split(',').map(x => x.trim()).filter(x => x && x !== 'Others');
const num = s => { const n = Number(String(s || '').replace(/,/g, '')); return Number.isFinite(n) ? n : 0; };
const MONTHS = { Jan: 1, Feb: 2, Mar: 3, Apr: 4, May: 5, Jun: 6, Jul: 7, Aug: 8, Sep: 9, Oct: 10, Nov: 11, Dec: 12 };
// "Jan 1, 2009" -> "2009-01-01". Chartmetric uses Jan 1, 1900 for "unknown".
const iso = s => { const m = String(s || '').match(/^(\w{3}) (\d{1,2}), (\d{4})$/); if (!m || m[3] === '1900') return null; return `${m[3]}-${String(MONTHS[m[1]]).padStart(2, '0')}-${m[2].padStart(2, '0')}`; };

const [head, ...body] = parseCsv(fs.readFileSync(FILE, 'utf8').replace(/^﻿/, ''));
const rows = body.map(r => Object.fromEntries(head.map((h, i) => [h.trim(), r[i] ?? ''])));
for (const need of ['Artist', 'Chartmetric Rank', 'Spotify Links', 'Spotify Followers']) {
  if (!head.includes(need)) { console.error(`Not a Chartmetric artists export: no "${need}" column.`); process.exit(1); }
}

const dropped = [];
const byName = new Map();
for (const r of rows) {
  const name = fixes.rename[r.Artist] || r.Artist.trim();
  const ids = [...r['Spotify Links'].matchAll(/artist\/(\w+)/g)].map(m => m[1]);
  const followers = num(r['Spotify Followers']);
  if (fixes.exclude[r.Artist]) { dropped.push(`${r.Artist}: ${fixes.exclude[r.Artist]}`); continue; }
  if (!ids.length) { dropped.push(`${r.Artist}: no Spotify id`); continue; }
  if (followers < MIN_FOLLOWERS && !fixes.keep.includes(r.Artist)) { dropped.push(`${r.Artist}: ${followers} Spotify followers`); continue; }
  const a = {
    id: ids[0],
    name,
    rank: num(r['Chartmetric Rank']),
    spotifyIds: ids,
    country: r.Country || null,
    region: r.Region || null,
    continent: r.Continent || null,
    type: r['Solo/Group'] === 'Group' ? 'group' : r['Solo/Group'] === 'Solo Artist' ? 'solo' : null,
    genres: list(r.Genres).filter(g => !BANNED_GENRES.has(g)),   // no plain "Rock", as in the album catalog
    moods: list(r.Moods),
    activities: list(r.Activities),
    label: r['Associated Labels'] && r['Associated Labels'] !== 'Unknown Label' ? r['Associated Labels'] : null,
    careerStage: r['Career Stage'] || null,
    firstRelease: iso(r['First Release Date']),
    latestRelease: iso(r['Latest Release Date']),
    _followers: followers,
  };
  const key = norm(name);
  const prev = byName.get(key);
  if (prev && prev._followers >= followers) { dropped.push(`${r.Artist}: duplicate of rank ${prev.rank}`); continue; }
  if (prev) dropped.push(`${prev.name}: duplicate of rank ${a.rank}`);
  byName.set(key, a);
}

// Their albums in the catalog: an album counts when the artist is its credit or one of the credited
// names ("Anderson .Paak & Cordae" belongs to both).
const albums = readJson(FILES.albums, []).filter(a => !a.hidden);
const albumsBy = new Map();
for (const al of albums) {
  for (const part of new Set([al.artist, ...String(al.artist).split(CREDIT_SPLIT)].map(norm))) {
    if (!part || !byName.has(part)) continue;
    if (!albumsBy.has(part)) albumsBy.set(part, []);
    albumsBy.get(part).push(al);
  }
}

const artists = [...byName.entries()]
  .map(([key, a]) => {
    const own = (albumsBy.get(key) || []).sort((x, y) => (x.year || 9999) - (y.year || 9999));
    const { _followers, ...rest } = a;
    return { ...rest, albumIds: own.map(al => al.id), albumCount: own.length };
  })
  .sort((x, y) => x.rank - y.rank);

writeJson(OUT, artists);
const withAlbums = artists.filter(a => a.albumCount).length;
console.log(`${rows.length} rows -> ${artists.length} artists in ${path.relative(process.cwd(), OUT)} (${withAlbums} with albums in the catalog, ${artists.length - withAlbums} without).`);
console.log(`Dropped ${dropped.length}:`);
for (const d of dropped) console.log('  ' + d);
