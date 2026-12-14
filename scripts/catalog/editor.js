#!/usr/bin/env node
/**
 * The catalog editor: a page on your own Mac for fixing Corners' album catalog.
 *
 *   npm run catalog:edit        then open http://localhost:4747
 *
 * Search the 500 albums, filter to the ones with no cover (or the ones to double-check), fix a
 * title/artist/year, paste a cover URL or drop an image file, pick from suggested covers, hide an
 * album, and publish to Firestore. Fixes are saved in overrides.json, which the build never
 * overwrites, so they survive a rebuild and are in git history.
 *
 * It listens on 127.0.0.1 only and uses service-account.json (for publishing and image uploads),
 * so it is a tool for you, not something to deploy. No dependencies beyond firebase-admin.
 */
const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFile } = require('child_process');
const importer = require('./importer');
const { FILES, readJson, writeJson, EDITABLE, baseRows, mergeOverrides, missingReport } = require('./lib');

const PORT = Number(process.env.PORT) || 4747;
const UA = 'CornersCatalogEditor/0.1 (local catalog tool)';
const BUCKET = 'thee-corners.firebasestorage.app';

const auto = () => readJson(FILES.auto, null);
const additions = () => readJson(FILES.additions, []);
// Every album before hand fixes: the 500 plus anything added in the editor.
const base = () => baseRows();
const overrides = () => readJson(FILES.overrides, {});

// A row as the page sees it: the merged album plus which fields are hand-fixed.
const view = row => ({ ...row, overridden: Object.keys(overrides()[row.id] || {}) });
const dirtyIds = () => readJson(FILES.state, { dirty: [] }).dirty;

// ── Saving ──────────────────────────────────────────────────────────────────────────────────
function rebuildFiles(ov) {
  writeJson(FILES.overrides, ov);
  const rows = mergeOverrides(base(), ov);
  writeJson(FILES.albums, rows);
  fs.writeFileSync(FILES.missing, missingReport(rows));
  return rows;
}

function markDirty(id) {
  const st = readJson(FILES.state, { dirty: [] });
  if (!st.dirty.includes(id)) st.dirty.push(id);
  writeJson(FILES.state, st);
}

function clean(patch) {
  const out = {};
  for (const [k, v] of Object.entries(patch)) {
    if (!EDITABLE.includes(k)) throw new Error(`Can't edit "${k}"`);
    if (v === null) { out[k] = null; continue; }   // null = back to the automatic value
    if (k === 'title' || k === 'artist') {
      if (typeof v !== 'string' || !v.trim() || v.length > 200) throw new Error(`${k} must be 1–200 characters`);
      out[k] = v.trim();
    } else if (k === 'year') {
      const y = Number(v);
      if (!Number.isInteger(y) || y < 1900 || y > 2100) throw new Error('year must be a 4-digit year');
      out[k] = y;
    } else if (k === 'cover') {
      if (typeof v !== 'string' || !/^https:\/\/\S+$/.test(v.trim()) || v.length > 400) throw new Error('cover must be an https:// image URL (under 400 characters)');
      out[k] = v.trim();
    } else if (k === 'label') {
      if (typeof v !== 'string' || !v.trim() || v.length > 120) throw new Error('label must be 1–120 characters');
      out[k] = v.trim();
    } else if (k === 'hidden') {
      out[k] = !!v;
    }
  }
  return out;
}

function saveOverride(id, patch) {
  const orig = base().find(r => r.id === id);
  if (!orig) throw new Error('Unknown album');
  const ov = overrides();
  const next = { ...(ov[id] || {}) };
  for (const [k, v] of Object.entries(clean(patch))) {
    // A value equal to what the build found isn't a fix, so it isn't kept as one (otherwise saving
    // an untouched panel would pin every field and a better rebuild couldn't improve it).
    if (v === null || (k === 'hidden' && v === false) || (k !== 'hidden' && v === orig[k])) delete next[k]; else next[k] = v;
  }
  if (Object.keys(next).length) ov[id] = next; else delete ov[id];
  markDirty(id);
  return view(rebuildFiles(ov).find(r => r.id === id));
}

// ── Suggestions ─────────────────────────────────────────────────────────────────────────────
// MusicBrainz asks for at most one request a second; every call to it waits its turn.
let mbLast = 0, mbQueue = Promise.resolve();
const mbTurn = () => (mbQueue = mbQueue.then(async () => {
  const wait = mbLast + 1300 - Date.now();
  if (wait > 0) await new Promise(r => setTimeout(r, wait));
  mbLast = Date.now();
}));

async function getJson(url) {
  const host = new URL(url).host;
  let res;
  // MusicBrainz and friends sometimes answer 503/429 under load: wait and try again.
  for (let attempt = 0; attempt < 5; attempt++) {
    if (host === 'musicbrainz.org') await mbTurn();
    res = await fetch(url, { headers: { 'User-Agent': UA } });
    if (res.status !== 503 && res.status !== 429) break;
    await new Promise(r => setTimeout(r, 3000 * (attempt + 1)));
  }
  if (!res.ok) throw new Error(`${res.status} from ${host}`);
  return res.json();
}

async function exists(url) {
  try { return (await fetch(url, { method: 'HEAD', headers: { 'User-Agent': UA } })).status === 200; } catch { return false; }
}

async function candidates(id, q) {
  const row = base().find(r => r.id === id);
  if (!row) throw new Error('Unknown album');
  const out = [];
  const search = async term => (await getJson('https://api.deezer.com/search/album?limit=12&q=' + encodeURIComponent(term))).data || [];
  // Deezer is picky about long exact titles, so if the search finds nothing try just the artist.
  let found = await search(q || `${row.artist} ${row.title}`);
  if (!found.length) found = await search(row.artist);
  for (const d of found) {
    if (d.cover_big && !d.cover_big.includes('/cover//')) {
      out.push({ url: d.cover_big, label: `${d.title} — ${d.artist && d.artist.name}`, source: 'Deezer' });
    }
  }
  if (row.mbid) {
    // Other pressings of the same album on the Cover Art Archive (a different edition's art).
    try {
      const j = await getJson(`https://musicbrainz.org/ws/2/release?release-group=${row.mbid}&limit=25&fmt=json`);
      const seen = new Set();
      for (const rel of (j.releases || []).slice(0, 10)) {
        const url = `https://coverartarchive.org/release/${rel.id}/front-500`;
        if (await exists(url) && !seen.has(rel.id)) {
          seen.add(rel.id);
          out.push({ url, label: `${rel.title} (${[rel.country, rel.date].filter(Boolean).join(' ')})`, source: 'Cover Art Archive' });
        }
        if (out.length > 20) break;
      }
    } catch { /* suggestions are best-effort */ }
  }
  return out;
}

// ── Adding albums that aren't in the Rolling Stone 500 ──────────────────────────────────────
// MusicBrainz release-group search (exact IDs, same source the build uses). One request per search,
// then a quick check of which results have a Cover Art Archive cover.
async function searchMusicBrainz(title, artist) {
  const esc = s => s.replace(/([+\-&|!(){}\[\]^"~*?:\\/])/g, '\\$1');
  const parts = [];
  if (title && title.trim()) parts.push(`releasegroup:(${esc(title.trim())})`);
  if (artist && artist.trim()) parts.push(`artist:(${esc(artist.trim())})`);
  if (!parts.length) throw new Error('Type an album title or an artist');
  const j = await getJson('https://musicbrainz.org/ws/2/release-group?fmt=json&limit=15&query=' + encodeURIComponent(parts.join(' AND ')));
  const results = (j['release-groups'] || []).map(g => ({
    mbid: g.id,
    title: g.title,
    artist: (g['artist-credit'] || []).map(c => (c.name || (c.artist && c.artist.name) || '') + (c.joinphrase || '')).join('').trim(),
    year: g['first-release-date'] ? Number(String(g['first-release-date']).slice(0, 4)) || null : null,
    type: [g['primary-type'], ...(g['secondary-types'] || [])].filter(Boolean).join(' + '),
  }));
  const known = new Set(base().map(r => r.id));
  await Promise.all(results.map(async r => {
    r.cover = `https://coverartarchive.org/release-group/${r.mbid}/front-500`;
    r.hasCover = await exists(r.cover);
    r.inCatalog = known.has(r.mbid);
  }));
  return results;
}

// Checks one album the way the add form does, and returns the catalog row for it.
function makeRow(a, rank, known) {
  const title = String(a.title || '').trim();
  const artist = String(a.artist || '').trim();
  const year = Number(a.year);
  if (!title || title.length > 200) throw new Error('Title must be 1–200 characters');
  if (!artist || artist.length > 200) throw new Error('Artist must be 1–200 characters');
  if (!Number.isInteger(year) || year < 1900 || year > 2100) throw new Error('Year must be a 4-digit year');
  const mbid = a.mbid && /^[0-9a-f-]{36}$/.test(a.mbid) ? a.mbid : null;
  // Same ids as the build: the MusicBrainz release group, else a slug.
  const slug = `${artist}-${title}`.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  const id = mbid || `add-${slug}`.slice(0, 40).replace(/-+$/, '');
  const existing = known.get(id);
  if (existing) throw new Error(`Already in the catalog: ${existing.title} by ${existing.artist}`);
  if (a.cover && !/^https:\/\/\S+$/.test(a.cover)) throw new Error('cover must be an https:// image URL');
  const row = {
    id, rank, title, artist, year, mbid,
    wikipedia: null,
    cover: a.cover || null,
    coverSource: a.cover ? (a.coverSource === 'deezer' ? 'deezer' : 'caa') : null,
    added: true,
  };
  if (Array.isArray(a.lists) && a.lists.length) row.lists = a.lists;
  // From a bulk import: genres (most important first) and the release date as given ("2015-03-15", "2015-03" or "2015").
  if (Array.isArray(a.genres)) {
    const g = a.genres.filter(x => typeof x === 'string' && x.trim() && x.length <= 60).map(x => x.trim()).slice(0, 12);
    if (g.length) row.genres = g;
  }
  if (typeof a.releaseDate === 'string' && /^\d{4}(-\d{2}(-\d{2})?)?$/.test(a.releaseDate)) row.releaseDate = a.releaseDate;
  return row;
}

function addAlbum(a) {
  const known = new Map(base().map(r => [r.id, r]));
  // Rolling Stone ranks are 1-500; additions follow in the order they were added.
  const row = makeRow(a, Math.max(500, ...base().map(r => r.rank || 0)) + 1, known);
  writeJson(FILES.additions, [...additions(), row]);
  markDirty(row.id);
  return view(rebuildFiles(overrides()).find(r => r.id === row.id));
}

// Many at once (a year's list). Duplicates and bad rows are skipped and reported, not fatal.
function addMany(items, list) {
  const known = new Map(base().map(r => [r.id, r]));
  let rank = Math.max(500, ...base().map(r => r.rank || 0));
  const list0 = additions();
  const added = [], skipped = [];
  for (const it of items) {
    try {
      const row = makeRow({ ...it, lists: list ? [{ name: list.name, year: list.year, rank: it.rank || null }] : undefined }, rank + 1, known);
      rank += 1;
      known.set(row.id, row);
      list0.push(row);
      added.push(row.id);
      markDirty(row.id);
    } catch (e) {
      skipped.push(`${it.artist} — ${it.title}: ${e.message}`);
    }
  }
  writeJson(FILES.additions, list0);
  rebuildFiles(overrides());
  return { added: added.length, skipped };
}

// ── Importing a "best of the year" list ─────────────────────────────────────────────────────
// Fetch/parse a page (or pasted text) into entries, then match each entry to MusicBrainz one at a
// time (the page calls /api/import/match per entry, so it can show progress).
async function importEntries({ url, text, artistFirst }) {
  if (url) {
    const html = await importer.fetchPage(url);
    const { pageTitle, entries } = importer.parsePage(html);
    if (!entries.length) throw new Error("Couldn't find a list of albums on that page. Paste the list instead.");
    return { pageTitle, entries };
  }
  const entries = importer.parseText(String(text || ''), artistFirst !== false);
  if (!entries.length) throw new Error('No albums found. Use one per line, like "Artist – Album".');
  return { pageTitle: '', entries };
}

const esc = s => s.replace(/([+\-&|!(){}\[\]^"~*?:\\/])/g, '\\$1');

async function matchEntry(entry, year) {
  const known = new Set(base().map(r => r.id));
  const q = (withDate) => `releasegroup:(${esc(entry.title)}) AND artist:(${esc(entry.artist)})`
    + (withDate ? ` AND firstreleasedate:[${year - 1} TO ${year}]` : '');
  let groups = [];
  // A year of 0 means unknown (a suggestion): search without the date range.
  for (const withDate of year ? [true, false] : [false]) {
    const j = await getJson('https://musicbrainz.org/ws/2/release-group?fmt=json&limit=6&query=' + encodeURIComponent(q(withDate)));
    groups = j['release-groups'] || [];
    if (groups.length) break;
  }
  const candidates = groups.map(g => {
    const c = {
      mbid: g.id,
      title: g.title,
      artist: (g['artist-credit'] || []).map(x => (x.name || (x.artist && x.artist.name) || '') + (x.joinphrase || '')).join('').trim(),
      year: g['first-release-date'] ? Number(String(g['first-release-date']).slice(0, 4)) || null : null,
      type: [g['primary-type'], ...(g['secondary-types'] || [])].filter(Boolean).join(' + '),
      cover: `https://coverartarchive.org/release-group/${g.id}/front-500`,
    };
    c.inCatalog = known.has(c.mbid);
    c.confident = importer.sameAlbum(c, entry) && (g.score || 0) >= 80;
    return c;
  });
  await Promise.all(candidates.map(async c => { c.hasCover = await exists(c.cover); }));

  // A cover from Deezer when the Cover Art Archive has none (new releases often don't yet).
  let deezer = null;
  if (!candidates.some(c => c.hasCover && c.confident)) {
    try {
      const d = await getJson('https://api.deezer.com/search/album?limit=10&q=' + encodeURIComponent(`artist:"${entry.artist}" album:"${entry.title}"`));
      const hit = (d.data || []).find(x => importer.sameAlbum({ title: x.title, artist: (x.artist && x.artist.name) || '' }, entry) && x.cover_big && !x.cover_big.includes('/cover//'));
      if (hit) deezer = hit.cover_big;
    } catch { /* best effort */ }
  }
  // A suggestion carries the cover its sender saw in the app's search.
  if (!deezer && entry.cover && /^https:\/\/\S+$/.test(entry.cover)) deezer = entry.cover;
  return { entry, candidates, deezer };
}

function removeAddition(id) {
  const list = additions();
  if (!list.some(r => r.id === id)) throw new Error('Only albums added in the editor can be deleted (hide the others)');
  writeJson(FILES.additions, list.filter(r => r.id !== id));
  const ov = overrides();
  delete ov[id];
  markDirty(id);
  rebuildFiles(ov);
}

// ── Suggestions from the app ────────────────────────────────────────────────────────────────
// People suggest albums from the add-albums search (profiles/{uid}/suggestions/{key}). This gathers
// everyone's, groups repeats (the doc id is the album's key), and leaves out what is already in
// the catalog or that you chose to ignore. Reviewing them is the Import panel's matching step.
const hasLetters = s => /[a-z0-9]/.test(importer.fold(s));

async function loadSuggestions() {
  bucket();   // starts the admin app
  const snap = await require('firebase-admin').firestore().collectionGroup('suggestions').get();
  const dismissed = new Set(readJson(FILES.dismissed, []));
  const rows = base();
  const groups = new Map();
  for (const d of snap.docs) {
    const v = d.data();
    if (typeof v.title !== 'string' || typeof v.artist !== 'string') continue;
    const g = groups.get(d.id) || { key: d.id, title: v.title, artist: v.artist, cover: v.cover || null, count: 0, latest: 0 };
    g.count += 1;
    g.latest = Math.max(g.latest, Number(v.createdAt) || 0);
    if (!g.cover && v.cover) g.cover = v.cover;
    groups.set(d.id, g);
  }
  const all = [...groups.values()];
  const open = all.filter(g => !dismissed.has(g.key)
    && !(hasLetters(g.title + g.artist) && rows.some(r => importer.sameAlbum(r, g))));
  open.sort((a, b) => b.count - a.count || b.latest - a.latest);
  return { suggestions: open, total: all.length, inCatalogOrIgnored: all.length - open.length };
}

function dismissSuggestions(keys) {
  const set = new Set(readJson(FILES.dismissed, []));
  keys.filter(k => typeof k === 'string').forEach(k => set.add(k));
  writeJson(FILES.dismissed, [...set]);
  return { ok: true };
}

// ── Reports from the app ────────────────────────────────────────────────────────────────────
// People report reviews (of catalog albums), comments (on weekly releases), drops and messages (in
// corners) and other people from the app; each is
// saved at profiles/{uid}/reports/{key}. This gathers them per item with the item as it reads now,
// so you can remove it or leave it. Items that are already gone drop out on their own.
const KINDS = ['album', 'release', 'post', 'user'];
const reportTarget = (db, r) => (r.kind === 'album' ? db.doc(`catalog/${r.parentId}/reviews/${r.targetId}`)
  : r.kind === 'release' ? db.doc(`releases/${r.parentId}/comments/${r.targetId}`)
  : r.kind === 'post' ? db.doc(`corners/${r.parentId}/posts/${r.targetId}`)
  : db.doc(`profiles/${r.targetId}`));
// What the item says now, in the same shape the app saved when it was reported.
const liveText = (kind, d) => (kind === 'user' ? `@${d.username}${d.bio ? ` — ${d.bio}` : ''}`
  : kind === 'post' && d.linkMeta ? `${d.linkMeta.title} — ${d.text || ''}` : String(d.text || ''));
const groupKey = r => `${r.kind}/${r.parentId}/${r.targetId}`;
const SAFE_ID = /^[A-Za-z0-9_-]{1,128}$/;

async function loadReports() {
  bucket();
  const db = require('firebase-admin').firestore();
  const dismissed = new Set(readJson(FILES.reportsDismissed, []));
  const snap = await db.collectionGroup('reports').get();
  const groups = new Map();
  for (const d of snap.docs) {
    const r = d.data();
    if (!KINDS.includes(r.kind) || !SAFE_ID.test(r.parentId || '') || !SAFE_ID.test(r.targetId || '')) continue;
    const k = groupKey(r);
    if (dismissed.has(k)) continue;
    const g = groups.get(k) || { key: k, kind: r.kind, parentId: r.parentId, targetId: r.targetId, authorUid: r.authorUid, snapshot: r.text, reasons: {}, count: 0, latest: 0 };
    g.count += 1;
    g.reasons[r.reason] = (g.reasons[r.reason] || 0) + 1;
    g.latest = Math.max(g.latest, Number(r.createdAt) || 0);
    groups.set(k, g);
  }
  const out = [];
  for (const g of groups.values()) {
    const live = await reportTarget(db, g).get();
    if (!live.exists) continue;   // already removed (by you, or by its author)
    const author = await db.doc(`profiles/${g.authorUid}`).get().catch(() => null);
    let about = '';
    if (g.kind === 'user') {
      about = 'a person';
    } else if (g.kind === 'post') {
      const c = await db.doc(`corners/${g.parentId}`).get().catch(() => null);
      about = c && c.exists ? `in corner “${c.data().name}”` : g.parentId;
    } else if (g.kind === 'album') {
      const a = base().find(x => x.id === g.parentId);
      about = a ? `${a.artist} — ${a.title}` : g.parentId;
    } else {
      const rel = await db.doc(`releases/${g.parentId}`).get().catch(() => null);
      about = rel && rel.exists ? `${rel.data().artist || ''} — ${rel.data().title || g.parentId}` : g.parentId;
    }
    const text = liveText(g.kind, live.data());
    out.push({ ...g, text, edited: text !== g.snapshot,
      author: author && author.exists ? author.data().username : g.authorUid, about });
  }
  out.sort((a, b) => b.count - a.count || b.latest - a.latest);
  return { reports: out };
}

// Removes the reported item and the reports about it.
async function removeReported(body) {
  const r = { kind: body.kind, parentId: body.parentId, targetId: body.targetId };
  if (!KINDS.includes(r.kind) || !SAFE_ID.test(r.parentId || '') || !SAFE_ID.test(r.targetId || '')) throw new Error('Bad report');
  if (r.kind === 'user') throw new Error('A person can’t be removed here: disable the account in the Firebase console (Authentication) if it needs to go');
  bucket();
  const admin = require('firebase-admin');
  const db = admin.firestore();
  const ref = reportTarget(db, r);
  if ((await ref.get()).exists) {
    await ref.delete();
    if (r.kind === 'release') await db.doc(`releases/${r.parentId}`).update({ commentCount: admin.firestore.FieldValue.increment(-1) });
  }
  const snap = await db.collectionGroup('reports').get();
  await Promise.all(snap.docs.filter(d => groupKey(d.data()) === groupKey(r)).map(d => d.ref.delete()));
  return { ok: true };
}

function dismissReport(key) {
  const set = new Set(readJson(FILES.reportsDismissed, []));
  if (typeof key === 'string') set.add(key);
  writeJson(FILES.reportsDismissed, [...set]);
  return { ok: true };
}

// ── Uploading a file you drop in ────────────────────────────────────────────────────────────
let adminApp;
function bucket() {
  const admin = require('firebase-admin');
  if (!adminApp) {
    adminApp = admin.initializeApp({
      credential: admin.credential.cert(readJson(path.join(__dirname, '../../service-account.json'), null)),
      storageBucket: BUCKET,
    });
  }
  return admin.storage().bucket();
}

const run = (cmd, args) => new Promise((resolve, reject) =>
  execFile(cmd, args, (err, stdout, stderr) => (err ? reject(new Error(stderr || err.message)) : resolve(stdout))));

async function uploadCover(id, base64) {
  if (!base().some(r => r.id === id)) throw new Error('Unknown album');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'corners-cover-'));
  const src = path.join(tmp, 'in');
  const dst = path.join(tmp, 'out.jpg');
  fs.writeFileSync(src, Buffer.from(base64, 'base64'));
  try {
    // A square-ish 600px JPEG is plenty for a cover; sips ships with macOS.
    await run('sips', ['-s', 'format', 'jpeg', '-s', 'formatOptions', '85', '-Z', '600', src, '--out', dst]);
  } catch {
    fs.copyFileSync(src, dst);   // not on a Mac / unreadable by sips: upload as given
  }
  const b = bucket();
  if (!(await b.exists())[0]) {
    throw new Error('Firebase Storage is not set up for this project yet. In the Firebase console open Build → Storage → Get started, then try again. (You can still paste an image URL.)');
  }
  const token = require('crypto').randomUUID();
  const name = `catalog/${id}-${Date.now()}.jpg`;
  await b.upload(dst, {
    destination: name,
    metadata: { contentType: 'image/jpeg', cacheControl: 'public, max-age=31536000', metadata: { firebaseStorageDownloadTokens: token } },
  });
  fs.rmSync(tmp, { recursive: true, force: true });
  const url = `https://firebasestorage.googleapis.com/v0/b/${BUCKET}/o/${encodeURIComponent(name)}?alt=media&token=${token}`;
  return saveOverride(id, { cover: url });
}

// ── Publishing ──────────────────────────────────────────────────────────────────────────────
function publish() {
  return new Promise(resolve => {
    execFile('node', [path.join(__dirname, 'publish.js'), '--prune'], { cwd: path.join(__dirname, '../..') }, (err, stdout, stderr) => {
      if (!err) writeJson(FILES.state, { dirty: [] });
      resolve({ ok: !err, output: (stdout + stderr).trim() });
    });
  });
}

// ── Server ──────────────────────────────────────────────────────────────────────────────────
const send = (res, code, body, type = 'application/json') => {
  res.writeHead(code, { 'Content-Type': type, 'Cache-Control': 'no-store' });
  res.end(type === 'application/json' ? JSON.stringify(body) : body);
};

const readBody = req => new Promise((resolve, reject) => {
  const chunks = [];
  let size = 0;
  req.on('data', c => { size += c.length; if (size > 40e6) { reject(new Error('Too large')); req.destroy(); } else chunks.push(c); });
  req.on('end', () => { try { resolve(chunks.length ? JSON.parse(Buffer.concat(chunks).toString()) : {}); } catch (e) { reject(e); } });
});

const server = http.createServer(async (req, res) => {
  // Only this machine, only this page: refuse other Host/Origin headers (DNS-rebinding guard).
  const okHost = new Set([`localhost:${PORT}`, `127.0.0.1:${PORT}`]);
  if (!okHost.has(req.headers.host || '')) return send(res, 403, { error: 'forbidden' });
  if (req.method === 'POST' && req.headers.origin && !okHost.has(new URL(req.headers.origin).host)) return send(res, 403, { error: 'forbidden' });

  const url = new URL(req.url, `http://${req.headers.host}`);
  try {
    if (req.method === 'GET' && url.pathname === '/') {
      return send(res, 200, fs.readFileSync(path.join(__dirname, 'editor.html'), 'utf8'), 'text/html; charset=utf-8');
    }
    // The artist catalog (artists.json, built by artists.js): look only, no editing here.
    if (req.method === 'GET' && url.pathname === '/artists') {
      return send(res, 200, fs.readFileSync(path.join(__dirname, 'artists.html'), 'utf8'), 'text/html; charset=utf-8');
    }
    if (req.method === 'GET' && url.pathname === '/api/artists') {
      const artists = readJson(path.join(__dirname, 'artists.json'), null);
      if (!artists) return send(res, 500, { error: 'No artist catalog yet. Run: npm run catalog:artists -- <Chartmetric artists CSV>' });
      const fixes = readJson(path.join(__dirname, 'artists-fixes.json'), { exclude: {} });
      // Each artist's albums as they are in the catalog now (title, year, cover), keyed by id.
      const wanted = new Set(artists.flatMap(a => a.albumIds || []));
      const albums = {};
      for (const al of readJson(FILES.albums, [])) {
        if (wanted.has(al.id) && !al.hidden) albums[al.id] = { title: al.title, artist: al.artist, year: al.year || null, cover: al.cover || null };
      }
      return send(res, 200, { artists, albums, excluded: fixes.exclude || {} });
    }
    if (req.method === 'GET' && url.pathname === '/api/state') {
      if (!auto()) return send(res, 500, { error: 'No catalog yet. Run: npm run catalog:build' });
      const ov = overrides();
      const rows = mergeOverrides(base(), ov).map(r => ({ ...r, overridden: Object.keys(ov[r.id] || {}) }));
      return send(res, 200, { albums: rows, dirty: dirtyIds() });
    }
    if (req.method === 'GET' && url.pathname === '/api/reports') return send(res, 200, await loadReports());
    if (req.method === 'GET' && url.pathname === '/api/suggestions') return send(res, 200, await loadSuggestions());
    if (req.method === 'GET' && url.pathname === '/api/mb-search') {
      return send(res, 200, { results: await searchMusicBrainz(url.searchParams.get('title'), url.searchParams.get('artist')) });
    }
    if (req.method === 'GET' && url.pathname === '/api/candidates') {
      return send(res, 200, { candidates: await candidates(url.searchParams.get('id'), url.searchParams.get('q')) });
    }
    if (req.method === 'POST') {
      const body = await readBody(req);
      if (url.pathname === '/api/import/fetch') return send(res, 200, await importEntries(body));
      if (url.pathname === '/api/import/match') return send(res, 200, await matchEntry(body.entry, Number(body.year) || (body.anyYear ? 0 : new Date().getFullYear())));
      if (url.pathname === '/api/reports/remove') return send(res, 200, await removeReported(body));
      if (url.pathname === '/api/reports/dismiss') return send(res, 200, dismissReport(body.key));
      if (url.pathname === '/api/suggestions/dismiss') return send(res, 200, dismissSuggestions(body.keys || []));
      if (url.pathname === '/api/import/commit') return send(res, 200, { ...addMany(body.items || [], body.list), dirty: dirtyIds() });
      if (url.pathname === '/api/save') return send(res, 200, { album: saveOverride(body.id, body.patch || {}), dirty: dirtyIds() });
      if (url.pathname === '/api/reset') {
        const ov = overrides();
        delete ov[body.id];
        markDirty(body.id);
        return send(res, 200, { album: view(rebuildFiles(ov).find(r => r.id === body.id)), dirty: dirtyIds() });
      }
      if (url.pathname === '/api/add') return send(res, 200, { album: addAlbum(body), dirty: dirtyIds() });
      if (url.pathname === '/api/remove') { removeAddition(body.id); return send(res, 200, { dirty: dirtyIds() }); }
      if (url.pathname === '/api/upload') return send(res, 200, { album: await uploadCover(body.id, body.data), dirty: dirtyIds() });
      if (url.pathname === '/api/publish') return send(res, 200, await publish());
    }
    send(res, 404, { error: 'not found' });
  } catch (e) {
    send(res, 400, { error: e.message });
  }
});

// Run directly it serves the page; required by another script (catalog:releases) it only lends its
// matching and adding functions, so nothing listens.
if (require.main === module) {
  server.listen(PORT, '127.0.0.1', () => console.log(`Catalog editor: http://localhost:${PORT}`));
}

module.exports = { matchEntry, addMany, rebuildFiles, overrides, base, getJson, exists };
