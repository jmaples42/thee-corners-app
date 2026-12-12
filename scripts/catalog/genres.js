#!/usr/bin/env node
/**
 * Fills in genres for catalog albums that have none (the Rolling Stone 500 and the weekly releases came
 * in before genres were collected). Writes genres.json ({ id: [genre, ...] }), which build/editor merge
 * into albums.json; an album's own genres (from a bulk import) always win. Nothing is published.
 *
 *   npm run catalog:genres -- ~/Downloads/rym-top10000.csv    # list first, then MusicBrainz for the rest
 *   npm run catalog:genres                                     # MusicBrainz only
 *
 * 1. The Rate Your Music list, when the album is in it (same title and artist): those are the same
 *    genres every other album page shows.
 * 2. MusicBrainz otherwise: the album's genre votes, most-voted first (about 1.1 s each, resumable).
 * 3. Brand-new albums have no votes yet, so the artist's own genres stand in (the first three credited
 *    artists, most-voted first); albums with no MusicBrainz id are matched to an artist by name, and
 *    only when the match is exact. Those albums are listed at the end so they can be checked.
 */
const fs = require('fs');
const path = require('path');
const importer = require('./importer');
const editor = require('./editor');
const { FILES, readJson, writeJson, BANNED_GENRES } = require('./lib');
const { readEntries, first } = require('./bulk');

const CACHE = path.join(__dirname, '.genres-cache.json');
const file = process.argv.slice(2).find(a => !a.startsWith('--'));
const MAX = 6;

// MusicBrainz genres are lowercase ("progressive rock"); the list's are title case ("Progressive Rock").
const KEEP_UPPER = new Set(['r&b', 'edm', 'idm', 'ebm', 'uk', 'us', 'ost', 'nwobhm', 'rnb']);
const pretty = g => g.split(/(\s+|-)/).map(w => (KEEP_UPPER.has(w.toLowerCase()) ? w.toUpperCase() : w.charAt(0).toUpperCase() + w.slice(1))).join('')
  .replace(/\bRnb\b/, 'R&B');

async function fromMusicBrainz(mbid) {
  const j = await editor.getJson(`https://musicbrainz.org/ws/2/release-group/${mbid}?fmt=json&inc=genres`);
  return (j.genres || []).sort((a, b) => (b.count || 0) - (a.count || 0)).map(g => pretty(g.name)).filter(g => !BANNED_GENRES.has(g)).slice(0, MAX);
}

async function artistGenres(a) {
  let ids = [];
  if (/^[0-9a-f]{8}-[0-9a-f-]{27}$/.test(a.id)) {
    const j = await editor.getJson(`https://musicbrainz.org/ws/2/release-group/${a.id}?fmt=json&inc=artist-credits`);
    ids = (j['artist-credit'] || []).map(c => c.artist && c.artist.id).filter(Boolean).slice(0, 3);
  } else {
    const q = encodeURIComponent(`artist:"${a.artist}"`);
    const j = await editor.getJson(`https://musicbrainz.org/ws/2/artist?fmt=json&limit=3&query=${q}`);
    const hit = (j.artists || []).find(x => x.name.toLowerCase() === a.artist.toLowerCase() && (x.score || 0) >= 95);
    if (hit) ids = [hit.id];
  }
  const votes = new Map();
  for (const id of ids) {
    const j = await editor.getJson(`https://musicbrainz.org/ws/2/artist/${id}?fmt=json&inc=genres`);
    for (const g of j.genres || []) votes.set(g.name, (votes.get(g.name) || 0) + (g.count || 0));
  }
  return [...votes].sort((x, y) => y[1] - x[1]).map(([g]) => pretty(g)).filter(g => !BANNED_GENRES.has(g)).slice(0, 4);
}

async function main() {
  const rows = readJson(FILES.albums, []).filter(a => !a.hidden && !(a.genres && a.genres.length));
  const out = readJson(FILES.genres, {});
  const cache = readJson(CACHE, {});
  const todo = rows.filter(a => !(out[a.id] && out[a.id].length));
  console.log(`${rows.length} albums have no genres; ${rows.length - todo.length} already filled in genres.json.`);

  // 1. the list
  let fromList = 0;
  if (file) {
    const entries = readEntries(file);
    const byKey = new Map();
    for (const e of entries) if (e.genres.length) byKey.set(importer.albumKey(first(e.title), first(e.artist)), e);
    for (const a of todo) {
      const e = byKey.get(importer.albumKey(a.title, a.artist));
      if (e) { out[a.id] = e.genres.slice(0, 12); fromList++; }
    }
    writeJson(FILES.genres, out);
    console.log(`  ${fromList} found in the list.`);
  }

  // 2. MusicBrainz for the rest
  const rest = todo.filter(a => !(out[a.id] && out[a.id].length) && /^[0-9a-f]{8}-[0-9a-f-]{27}$/.test(a.id));
  const skipped = todo.filter(a => !(out[a.id] && out[a.id].length)).length - rest.length;
  console.log(`  ${rest.length} to look up on MusicBrainz${skipped ? ` (${skipped} have no MusicBrainz id)` : ''}.`);
  let n = 0, got = 0;
  for (const a of rest) {
    try {
      if (!(a.id in cache)) cache[a.id] = await fromMusicBrainz(a.id);
      if (cache[a.id].length) { out[a.id] = cache[a.id]; got++; }
    } catch (e) { console.log(`  ${a.title}: ${e.message}`); }
    if (++n % 25 === 0) { writeJson(CACHE, cache); writeJson(FILES.genres, out); console.log(`  ${n}/${rest.length}`); }
  }
  writeJson(CACHE, cache);
  writeJson(FILES.genres, out);

  // 3. the artist's genres for whatever is left
  const left = todo.filter(a => !(out[a.id] && out[a.id].length));
  const viaArtist = [];
  for (const a of left) {
    const key = `artist:${a.id}`;
    try {
      if (!(key in cache)) cache[key] = await artistGenres(a);
      if (cache[key].length) { out[a.id] = cache[key]; viaArtist.push(`${a.artist} - ${a.title}: ${cache[key].join(', ')}`); }
    } catch (e) { console.log(`  ${a.title}: ${e.message}`); }
  }
  writeJson(CACHE, cache);
  writeJson(FILES.genres, out);
  if (viaArtist.length) console.log(`\nGenres taken from the artist (${viaArtist.length}):\n  ${viaArtist.join('\n  ')}`);
  editor.rebuildFiles(editor.overrides());
  const after = readJson(FILES.albums, []).filter(a => !a.hidden && !(a.genres && a.genres.length)).length;
  console.log(`\nFilled in ${fromList} from the list and ${got} from MusicBrainz. ${after} albums still have no genres.`);
  console.log('Genres written to genres.json; albums.json rebuilt. Nothing published.');
}

main().then(() => process.exit(0), e => { console.error(e); process.exit(1); });
