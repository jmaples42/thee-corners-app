#!/usr/bin/env node
/**
 * Builds artists.json, Corners' artist catalog: every artist credited on a catalog album, plus the
 * Chartmetric top artists. One entry per artist, keyed by their MusicBrainz artist id. Published to
 * Firestore as artists/{id} by publish-artists.js.
 *
 *   npm run catalog:artists                                   # look up what's new, then rebuild artists.json
 *   npm run catalog:artists -- --chartmetric <artists CSV>    # first read a new Chartmetric export
 *   npm run catalog:artists -- --sample 30                    # only 30 lookups of each kind (try it out)
 *   npm run catalog:artists -- --offline                      # rebuild from what's already looked up
 *   npm run catalog:artists:publish -- --prune
 *
 * Where each field comes from:
 *   MusicBrainz  id, name, disambiguation, type (solo/group), country, area, active years, Spotify ids,
 *                which catalog albums are theirs (from each album's artist credit, so
 *                "Anderson .Paak & Cordae" counts for both)
 *   catalog      genres: the most common genres across their albums in the catalog
 *   Chartmetric  status (career stage: Legendary, Superstar, Mainstream, Mid-Level, Developing), rank,
 *                moods, activities, current label, first and latest release; and genres for an artist
 *                with no albums in the catalog (MusicBrainz's own genre votes after that)
 * Chartmetric's streaming and social numbers, audience data and pronouns are never kept.
 *
 * Lookups are cached in .artists-cache.json (about 1.3 s each, MusicBrainz's limit), so the first run
 * takes a few hours and later runs only look up albums and artists that are new: run it after adding
 * albums. Ctrl+C saves and stops; run again to resume.
 *
 * Chartmetric rows are cleaned with artists-fixes.json ("exclude" non-artists, "keep" small profiles
 * that are real, "rename"); profiles with under 1,000 Spotify followers are dropped. The cleaned rows
 * are kept in chartmetric-artists.json, so later runs don't need the CSV.
 */
const fs = require('fs');
const path = require('path');
const editor = require('./editor');
const { readJson, writeJson, FILES, BANNED_GENRES } = require('./lib');

const args = process.argv.slice(2);
const flag = n => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : null; };
const CSV = flag('--chartmetric');
const SAMPLE = Number(flag('--sample')) || 0;
const OFFLINE = args.includes('--offline');
const OUT = path.join(__dirname, 'artists.json');
const CM_FILE = path.join(__dirname, 'chartmetric-artists.json');
const CACHE = path.join(__dirname, '.artists-cache.json');
const fixes = readJson(path.join(__dirname, 'artists-fixes.json'), { exclude: {}, keep: [], rename: {} });
const MIN_FOLLOWERS = 1000;
const VARIOUS = '89ad4ac3-39f7-470e-963a-56509c546377';   // MusicBrainz's "Various Artists"
const MAX_GENRES = 6;
const MB = 'https://musicbrainz.org/ws/2';

const norm = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/^the\s+/, '').replace(/[^a-z0-9]+/g, ' ').trim();
const regionName = (() => { const d = new Intl.DisplayNames(['en'], { type: 'region' }); return c => { try { return c && c.length === 2 ? d.of(c) : null; } catch { return null; } }; })();
const KEEP_UPPER = new Set(['r&b', 'edm', 'idm', 'ebm', 'uk', 'us', 'ost', 'nwobhm']);
const pretty = g => g.split(/(\s+|-)/).map(w => (KEEP_UPPER.has(w.toLowerCase()) ? w.toUpperCase() : w.charAt(0).toUpperCase() + w.slice(1))).join('');
const noBanned = gs => gs.filter(g => !BANNED_GENRES.has(g));

// ── Chartmetric ──────────────────────────────────────────────────────────────────────────────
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
const list = s => String(s || '').split(',').map(x => x.trim()).filter(x => x && x !== 'Others');
const num = s => { const n = Number(String(s || '').replace(/,/g, '')); return Number.isFinite(n) ? n : 0; };
const MONTHS = { Jan: 1, Feb: 2, Mar: 3, Apr: 4, May: 5, Jun: 6, Jul: 7, Aug: 8, Sep: 9, Oct: 10, Nov: 11, Dec: 12 };
const iso = s => { const m = String(s || '').match(/^(\w{3}) (\d{1,2}), (\d{4})$/); if (!m || m[3] === '1900') return null; return `${m[3]}-${String(MONTHS[m[1]]).padStart(2, '0')}-${m[2].padStart(2, '0')}`; };

function readChartmetric(file) {
  const [head, ...body] = parseCsv(fs.readFileSync(file, 'utf8').replace(/^﻿/, ''));
  for (const need of ['Artist', 'Chartmetric Rank', 'Spotify Links', 'Spotify Followers']) {
    if (!head.includes(need)) throw new Error(`Not a Chartmetric artists export: no "${need}" column.`);
  }
  const rows = body.map(r => Object.fromEntries(head.map((h, i) => [h.trim(), r[i] ?? ''])));
  const dropped = [];
  const byName = new Map();
  for (const r of rows) {
    const spotifyIds = [...r['Spotify Links'].matchAll(/artist\/(\w+)/g)].map(m => m[1]);
    const followers = num(r['Spotify Followers']);
    if (fixes.exclude[r.Artist]) { dropped.push(`${r.Artist}: ${fixes.exclude[r.Artist]}`); continue; }
    if (!spotifyIds.length) { dropped.push(`${r.Artist}: no Spotify id`); continue; }
    if (followers < MIN_FOLLOWERS && !fixes.keep.includes(r.Artist)) { dropped.push(`${r.Artist}: ${followers} Spotify followers`); continue; }
    const a = {
      name: fixes.rename[r.Artist] || r.Artist.trim(),
      rank: num(r['Chartmetric Rank']),
      spotifyIds,
      country: r.Country || null,
      type: r['Solo/Group'] === 'Group' ? 'group' : r['Solo/Group'] === 'Solo Artist' ? 'solo' : null,
      status: r['Career Stage'] || null,
      genres: noBanned(list(r.Genres)),
      moods: list(r.Moods),
      activities: list(r.Activities),
      label: r['Associated Labels'] && r['Associated Labels'] !== 'Unknown Label' ? r['Associated Labels'] : null,
      firstRelease: iso(r['First Release Date']),
      latestRelease: iso(r['Latest Release Date']),
      followers,
    };
    const key = norm(a.name);
    const prev = byName.get(key);
    if (prev && prev.followers >= followers) { dropped.push(`${r.Artist}: duplicate of rank ${prev.rank}`); continue; }
    if (prev) dropped.push(`${prev.name}: duplicate of rank ${a.rank}`);
    byName.set(key, a);
  }
  const out = [...byName.values()].sort((x, y) => x.rank - y.rank).map(({ followers, ...rest }) => rest);
  console.log(`Chartmetric: ${rows.length} rows -> ${out.length} artists (${dropped.length} dropped).`);
  for (const d of dropped) console.log('  dropped ' + d);
  return out;
}

// ── MusicBrainz lookups (cached) ─────────────────────────────────────────────────────────────
const cache = Object.assign({ credits: {}, spotify: {}, artists: {} }, readJson(CACHE, {}));
const save = () => writeJson(CACHE, cache);

// One album per distinct credit ("Anderson .Paak & Cordae") tells us the MusicBrainz artists behind it.
const creditOf = rg => (rg['artist-credit'] || []).filter(c => c.artist && c.artist.id).map(c => ({ id: c.artist.id, name: c.artist.name, type: c.artist.type || null, country: c.artist.country || null, disambiguation: c.artist.disambiguation || '' }));

async function run(label, keys, fn) {
  const todo = SAMPLE ? keys.slice(0, SAMPLE) : keys;   // --sample: that many of each kind
  if (!todo.length) return;
  console.log(`${label}: looking up ${todo.length}${keys.length > todo.length ? ` of ${keys.length}` : ''} (about ${Math.ceil(todo.length * 1.3 / 60)} min).`);
  let done = 0; const t0 = Date.now();
  for (const k of todo) {
    try { await fn(k); } catch (e) { console.log(`  ${k}: ${e.message}`); }
    if (++done % 50 === 0) { save(); const left = Math.round((todo.length - done) * (Date.now() - t0) / done / 60000); console.log(`  ${done}/${todo.length} (about ${left} min left)`); }
  }
  save();
}

async function lookups(albums, cm) {
  // 1. Album credits: one release group per distinct credit string.
  const byCredit = new Map();
  for (const al of albums) if (al.mbid && !byCredit.has(al.artist)) byCredit.set(al.artist, al.mbid);
  await run('Album credits', [...byCredit.keys()].filter(c => !(c in cache.credits)), async credit => {
    const rg = await editor.getJson(`${MB}/release-group/${byCredit.get(credit)}?inc=artist-credits&fmt=json`);
    cache.credits[credit] = creditOf(rg);
  });
  // 2. Chartmetric artists to MusicBrainz, by their Spotify link (exact).
  const spotifyKeys = cm.map(a => a.spotifyIds[0]).filter(id => !(id in cache.spotify));
  await run('Chartmetric artists by Spotify link', spotifyKeys, async sid => {
    let id = null;
    try {
      const u = await editor.getJson(`${MB}/url?resource=${encodeURIComponent('https://open.spotify.com/artist/' + sid)}&inc=artist-rels&fmt=json`);
      const rel = (u.relations || []).find(r => r.artist);
      id = rel ? rel.artist.id : null;
    } catch (e) { if (!/^404/.test(e.message)) throw e; }
    cache.spotify[sid] = id;
  });
  // 3. Each artist's own page: area, active years, Spotify links, genre votes.
  const ids = new Set();
  for (const cr of Object.values(cache.credits)) for (const c of cr) ids.add(c.id);
  for (const id of Object.values(cache.spotify)) if (id) ids.add(id);
  ids.delete(VARIOUS);
  await run('Artists', [...ids].filter(id => !(id in cache.artists)), async id => {
    const a = await editor.getJson(`${MB}/artist/${id}?inc=genres+url-rels&fmt=json`);
    cache.artists[id] = {
      name: a.name, type: a.type || null, country: a.country || null, area: (a.area && a.area.name) || null,
      disambiguation: a.disambiguation || '',
      begin: (a['life-span'] && a['life-span'].begin) || null, end: (a['life-span'] && a['life-span'].end) || null,
      genres: (a.genres || []).sort((x, y) => y.count - x.count).map(g => g.name),
      spotifyIds: (a.relations || []).map(r => r.url && (r.url.resource.match(/open\.spotify\.com\/artist\/(\w+)/) || [])[1]).filter(Boolean),
    };
  });
}

// ── Build ────────────────────────────────────────────────────────────────────────────────────
const TYPE = { Person: 'solo', Character: 'solo', Group: 'group', Orchestra: 'group', Choir: 'group' };
const year = d => (d ? Number(String(d).slice(0, 4)) || null : null);

function build(albums, cm) {
  const artists = new Map();   // id -> entry
  const entry = (id, credit) => {
    if (!artists.has(id)) {
      const mb = cache.artists[id] || {};
      artists.set(id, {
        id, mbid: id.startsWith('sp-') ? null : id,
        name: mb.name || credit.name,
        disambiguation: mb.disambiguation || credit.disambiguation || null,
        type: TYPE[mb.type || credit.type] || null,
        country: regionName(mb.country || credit.country),
        area: mb.area || null,
        // MusicBrainz's life-span is birth and death for a person, formed and split for a group.
        ...((mb.type || credit.type) === 'Person'
          ? { born: year(mb.begin), died: year(mb.end), activeFrom: null, activeTo: null }
          : { born: null, died: null, activeFrom: year(mb.begin), activeTo: year(mb.end) }),
        spotifyIds: [...(mb.spotifyIds || [])],
        status: null, rank: null,
        genres: [], genresFrom: null,
        moods: [], activities: [], label: null, firstRelease: null, latestRelease: null,
        albumIds: [], _albumGenres: new Map(),
      });
    }
    return artists.get(id);
  };

  // Albums: every credited artist gets the album.
  let unresolved = 0;
  for (const al of albums) {
    const credit = cache.credits[al.artist];
    if (!credit) { unresolved++; continue; }
    for (const c of credit) {
      if (c.id === VARIOUS) continue;
      const a = entry(c.id, c);
      if (a.albumIds.includes(al.id)) continue;
      a.albumIds.push(al.id);
      (al.genres || []).forEach((g, i) => { const w = a._albumGenres.get(g) || [0, 99]; a._albumGenres.set(g, [w[0] + 1, Math.min(w[1], i)]); });
    }
  }

  // Chartmetric: matched by Spotify link, else by name to an artist already here, else on their own.
  const byName = new Map();
  for (const a of artists.values()) { const k = norm(a.name); if (!byName.has(k)) byName.set(k, a); }
  let viaSpotify = 0, viaName = 0, alone = 0;
  for (const c of cm) {
    const mbid = cache.spotify[c.spotifyIds[0]];
    let a;
    if (mbid && mbid !== VARIOUS) { a = entry(mbid, { name: c.name }); viaSpotify++; }
    else if (byName.has(norm(c.name))) { a = byName.get(norm(c.name)); viaName++; }
    else { a = entry('sp-' + c.spotifyIds[0], { name: c.name }); alone++; }
    a.status = c.status; a.rank = c.rank;
    a.spotifyIds = [...new Set([...c.spotifyIds, ...a.spotifyIds])];
    a.country = a.country || c.country; a.type = a.type || c.type;
    Object.assign(a, { moods: c.moods, activities: c.activities, label: c.label, firstRelease: c.firstRelease, latestRelease: c.latestRelease });
    a._cmGenres = c.genres;
  }

  // Genres: their albums' most common genres (ties: the one albums list first), else Chartmetric's,
  // else MusicBrainz's genre votes.
  const albumYear = new Map(albums.map(al => [al.id, al.year || 9999]));
  const albumDate = new Map(albums.map(al => [al.id, al.releaseDate || (al.year ? String(al.year) : null)]));
  const out = [...artists.values()].map(a => {
    const fromAlbums = [...a._albumGenres.entries()].sort((x, y) => y[1][0] - x[1][0] || x[1][1] - y[1][1]).map(([g]) => g);
    const mbGenres = noBanned(((cache.artists[a.id] || {}).genres || []).map(pretty));
    if (fromAlbums.length) { a.genres = fromAlbums.slice(0, MAX_GENRES); a.genresFrom = 'albums'; }
    else if ((a._cmGenres || []).length) { a.genres = a._cmGenres.slice(0, MAX_GENRES); a.genresFrom = 'chartmetric'; }
    else if (mbGenres.length) { a.genres = mbGenres.slice(0, MAX_GENRES); a.genresFrom = 'musicbrainz'; }
    a.albumIds.sort((x, y) => albumYear.get(x) - albumYear.get(y));
    // First and latest release: Chartmetric's (whole career) widened by their albums in the catalog.
    // A date from the catalog may be just a year.
    const dates = [a.firstRelease, a.latestRelease, ...a.albumIds.map(id => albumDate.get(id))].filter(Boolean).sort();
    if (dates.length) { a.firstRelease = dates[0]; a.latestRelease = dates[dates.length - 1]; }
    const { _albumGenres, _cmGenres, ...rest } = a;
    return { ...rest, albumCount: a.albumIds.length };
  });
  out.sort((x, y) => (x.rank || 1e9) - (y.rank || 1e9) || y.albumCount - x.albumCount || x.name.localeCompare(y.name));
  return { out, unresolved, viaSpotify, viaName, alone };
}

async function main() {
  let cm = readJson(CM_FILE, []);
  if (CSV) { cm = readChartmetric(CSV); writeJson(CM_FILE, cm); }
  const albums = readJson(FILES.albums, []).filter(a => !a.hidden);
  process.on('SIGINT', () => { save(); console.log('\nStopped; progress saved. Run the same command to resume.'); process.exit(0); });
  if (!OFFLINE) await lookups(albums, cm);
  const { out, unresolved, viaSpotify, viaName, alone } = build(albums, cm);
  writeJson(OUT, out);
  const n = k => out.filter(k).length;
  console.log(`\n${out.length} artists in ${path.relative(process.cwd(), OUT)}: ${n(a => a.albumCount)} with albums in the catalog, ${n(a => a.status)} with a status.`);
  console.log(`Chartmetric artists matched to MusicBrainz: ${viaSpotify} by Spotify link, ${viaName} by name, ${alone} not found (kept under their Spotify id).`);
  console.log(`Genres from albums ${n(a => a.genresFrom === 'albums')}, Chartmetric ${n(a => a.genresFrom === 'chartmetric')}, MusicBrainz ${n(a => a.genresFrom === 'musicbrainz')}, none ${n(a => !a.genres.length)}.`);
  console.log(`Country known for ${n(a => a.country)}, solo/group for ${n(a => a.type)}, born year for ${n(a => a.born)}, formed year for ${n(a => a.activeFrom)}, first release for ${n(a => a.firstRelease)}.`);
  if (unresolved) console.log(`${unresolved} albums not credited to anyone yet (not looked up, or no MusicBrainz id).`);
  console.log('ARTISTS-BUILD-DONE');
}

main().catch(e => { save(); console.error(e); process.exit(1); });
