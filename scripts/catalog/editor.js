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
const { FILES, readJson, writeJson, EDITABLE, mergeOverrides, missingReport } = require('./lib');

const PORT = Number(process.env.PORT) || 4747;
const UA = 'CornersCatalogEditor/0.1 (local catalog tool)';
const BUCKET = 'thee-corners.firebasestorage.app';

const auto = () => readJson(FILES.auto, null);
const overrides = () => readJson(FILES.overrides, {});

// A row as the page sees it: the merged album plus which fields are hand-fixed.
const view = row => ({ ...row, overridden: Object.keys(overrides()[row.id] || {}) });
const dirtyIds = () => readJson(FILES.state, { dirty: [] }).dirty;

// ── Saving ──────────────────────────────────────────────────────────────────────────────────
function rebuildFiles(ov) {
  writeJson(FILES.overrides, ov);
  const rows = mergeOverrides(auto(), ov);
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
    } else if (k === 'hidden') {
      out[k] = !!v;
    }
  }
  return out;
}

function saveOverride(id, patch) {
  const base = auto().find(r => r.id === id);
  if (!base) throw new Error('Unknown album');
  const ov = overrides();
  const next = { ...(ov[id] || {}) };
  for (const [k, v] of Object.entries(clean(patch))) {
    // A value equal to what the build found isn't a fix, so it isn't kept as one (otherwise saving
    // an untouched panel would pin every field and a better rebuild couldn't improve it).
    if (v === null || (k === 'hidden' && v === false) || (k !== 'hidden' && v === base[k])) delete next[k]; else next[k] = v;
  }
  if (Object.keys(next).length) ov[id] = next; else delete ov[id];
  markDirty(id);
  return view(rebuildFiles(ov).find(r => r.id === id));
}

// ── Suggestions ─────────────────────────────────────────────────────────────────────────────
async function getJson(url) {
  const res = await fetch(url, { headers: { 'User-Agent': UA } });
  if (!res.ok) throw new Error(`${res.status} from ${new URL(url).host}`);
  return res.json();
}

async function exists(url) {
  try { return (await fetch(url, { method: 'HEAD', headers: { 'User-Agent': UA } })).status === 200; } catch { return false; }
}

async function candidates(id, q) {
  const row = auto().find(r => r.id === id);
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
  if (!auto().some(r => r.id === id)) throw new Error('Unknown album');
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
    if (req.method === 'GET' && url.pathname === '/api/state') {
      if (!auto()) return send(res, 500, { error: 'No catalog yet. Run: npm run catalog:build' });
      const ov = overrides();
      const rows = mergeOverrides(auto(), ov).map(r => ({ ...r, overridden: Object.keys(ov[r.id] || {}) }));
      return send(res, 200, { albums: rows, dirty: dirtyIds() });
    }
    if (req.method === 'GET' && url.pathname === '/api/candidates') {
      return send(res, 200, { candidates: await candidates(url.searchParams.get('id'), url.searchParams.get('q')) });
    }
    if (req.method === 'POST') {
      const body = await readBody(req);
      if (url.pathname === '/api/save') return send(res, 200, { album: saveOverride(body.id, body.patch || {}), dirty: dirtyIds() });
      if (url.pathname === '/api/reset') {
        const ov = overrides();
        delete ov[body.id];
        markDirty(body.id);
        return send(res, 200, { album: view(rebuildFiles(ov).find(r => r.id === body.id)), dirty: dirtyIds() });
      }
      if (url.pathname === '/api/upload') return send(res, 200, { album: await uploadCover(body.id, body.data), dirty: dirtyIds() });
      if (url.pathname === '/api/publish') return send(res, 200, await publish());
    }
    send(res, 404, { error: 'not found' });
  } catch (e) {
    send(res, 400, { error: e.message });
  }
});

server.listen(PORT, '127.0.0.1', () => console.log(`Catalog editor: http://localhost:${PORT}`));
