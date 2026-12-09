#!/usr/bin/env node
/**
 * Builds Corners' internal album catalog (scripts/catalog/albums.json) from the Rolling Stone
 * 500 Greatest Albums table on Wikipedia:WikiProject_Albums/500.
 *
 *   npm run catalog:build            # resolve everything (cached), write albums.json + report
 *   npm run catalog:build -- --fresh # ignore the cache and look everything up again
 *
 * How an album gets its cover (first hit wins; coverSource records which):
 *   1. 'caa'          Wikipedia article -> Wikidata -> MusicBrainz release group -> Cover Art Archive.
 *                     Exact by ID, so a self-titled album can't be confused with another one.
 *   2. 'caa-release'  The release group has no front cover, but one of its releases (a specific
 *                     pressing) does.
 *   3. 'deezer'       Deezer search, accepted only if the title and artist match exactly after
 *                     stripping "(Remastered)"-type suffixes. Worth a glance in the report.
 *   4. none           Listed in missing-covers.txt for a person to fill in.
 *
 * Hand fixes live in overrides.json (never overwritten by this script); see README.md here.
 * Network use is polite: MusicBrainz is held to one request a second and everything sends a
 * User-Agent. Results are cached in .cache.json (gitignored) so re-runs take seconds.
 */
const fs = require('fs');
const path = require('path');
const { FILES, readJson, writeJson, mergeOverrides, missingReport } = require('./lib');

const DIR = __dirname;
const CACHE = path.join(DIR, '.cache.json');
const FRESH = process.argv.includes('--fresh');

const UA = 'CornersCatalogBuilder/0.1 (album catalog build script)';
const sleep = ms => new Promise(r => setTimeout(r, ms));
const cache = !FRESH && fs.existsSync(CACHE) ? JSON.parse(fs.readFileSync(CACHE, 'utf8')) : {};
const saveCache = () => fs.writeFileSync(CACHE, JSON.stringify(cache));

async function getJson(url, tries = 3) {
  for (let i = 0; i < tries; i++) {
    try {
      const res = await fetch(url, { headers: { 'User-Agent': UA } });
      if (res.ok) return await res.json();
      if (res.status === 404) return null;
    } catch { /* retry */ }
    await sleep(1500 * (i + 1));
  }
  return null;
}

async function exists(url) {
  // HEAD follows the Cover Art Archive redirect; 200 means a real image is behind it.
  try {
    const res = await fetch(url, { method: 'HEAD', headers: { 'User-Agent': UA }, redirect: 'follow' });
    return res.status === 200;
  } catch { return false; }
}

// MusicBrainz asks for at most one request a second.
let lastMb = 0;
async function mbJson(url) {
  const wait = lastMb + 1100 - Date.now();
  if (wait > 0) await sleep(wait);
  lastMb = Date.now();
  return getJson(url);
}

// ── 1. The Wikipedia table ───────────────────────────────────────────────────────────────────
function parseTable(wikitext) {
  const albums = [];
  for (const row of wikitext.split(/\n\|-\s*\n/)) {
    // Cells start with "|" or "!"; a line that starts with neither continues the previous cell.
    const cells = [];
    for (const line of row.split('\n')) {
      if (/^[|!]/.test(line) && !/^\|[}+]/.test(line)) cells.push(line.replace(/^[|!]/, ''));
      else if (cells.length) cells[cells.length - 1] += ' ' + line;
    }
    if (cells.length < 4 || !/^\d+$/.test(cells[0].trim())) continue;
    const link = s => {
      const m = s.match(/\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/);
      return m ? { article: m[1].trim(), text: (m[2] || m[1]).trim() } : null;
    };
    const alb = link(cells[1]);
    const art = link(cells[2]);
    const year = cells[3].match(/\d{4}/);
    if (!alb || !year) continue;
    albums.push({
      rank: Number(cells[0].trim()),
      article: alb.article,
      title: alb.text,
      artist: art ? art.text : cells[2].replace(/\[\[|\]\]|''/g, '').trim(),
      year: Number(year[0]),
    });
  }
  return albums;
}

// ── 2. Wikipedia article -> Wikidata item -> MusicBrainz release group ───────────────────────
async function resolveIds(albums) {
  for (let i = 0; i < albums.length; i += 50) {
    const batch = albums.slice(i, i + 50);
    const todo = batch.filter(a => !(`qid:${a.article}` in cache));
    if (!todo.length) continue;
    const j = await getJson('https://en.wikipedia.org/w/api.php?action=query&prop=pageprops&ppprop=wikibase_item&redirects=1&format=json&formatversion=2&titles='
      + encodeURIComponent(todo.map(a => a.article).join('|')));
    const q = j && j.query;
    if (!q) { console.warn(`  warning: Wikipedia lookup failed for ranks ${batch[0].rank}-${batch[batch.length - 1].rank}; re-run to retry`); continue; }
    const norm = Object.fromEntries((q.normalized || []).map(n => [n.from, n.to]));
    const redir = Object.fromEntries((q.redirects || []).map(r => [r.from, r.to]));
    const byTitle = Object.fromEntries(q.pages.map(p => [p.title, p.pageprops && p.pageprops.wikibase_item]));
    for (const a of todo) {
      const t0 = norm[a.article] || a.article;
      cache[`qid:${a.article}`] = byTitle[redir[t0] || t0] || null;
    }
  }
  const qids = [...new Set(albums.map(a => cache[`qid:${a.article}`]).filter(Boolean))].filter(id => !(`mb:${id}` in cache));
  for (let i = 0; i < qids.length; i += 50) {
    const batch = qids.slice(i, i + 50);
    const j = await getJson('https://www.wikidata.org/w/api.php?action=wbgetentities&props=claims&format=json&ids=' + batch.join('|'));
    for (const id of batch) {
      const claims = j && j.entities && j.entities[id] && j.entities[id].claims;
      const p436 = claims && claims.P436 && claims.P436[0];
      cache[`mb:${id}`] = (p436 && p436.mainsnak.datavalue && p436.mainsnak.datavalue.value) || null;
    }
  }
  saveCache();
  const noId = albums.filter(a => !cache[`mb:${cache[`qid:${a.article}`]}`]);
  if (noId.length) console.log(`  ${noId.length} albums have no MusicBrainz ID (ranks: ${noId.map(a => a.rank).join(', ')})`);
}

// ── 3. Covers ────────────────────────────────────────────────────────────────────────────────
const caaGroup = mbid => `https://coverartarchive.org/release-group/${mbid}/front-500`;
const caaRelease = id => `https://coverartarchive.org/release/${id}/front-500`;

const norm = s => s.toLowerCase()
  .replace(/[‘’`]/g, "'")
  .replace(/\s*[([](?:\d{4}\s+)?(?:remaster(?:ed)?|deluxe|expanded|anniversary|legacy|mono|stereo|bonus)[^)\]]*[)\]]/gi, '')
  .replace(/^the\s+/, '')
  .replace(/[^a-z0-9]+/g, ' ').trim();

async function findCover(a, mbid) {
  const key = `cover:${a.rank}:${a.title}:${mbid || ''}`;
  if (key in cache) return cache[key];
  let result = { cover: null, coverSource: null };

  if (mbid && await exists(caaGroup(mbid))) {
    result = { cover: caaGroup(mbid), coverSource: 'caa' };
  } else {
    if (mbid) {
      // A specific pressing may have art when the group as a whole doesn't.
      const j = await mbJson(`https://musicbrainz.org/ws/2/release?release-group=${mbid}&limit=25&fmt=json`);
      for (const rel of ((j && j.releases) || []).slice(0, 12)) {
        if (await exists(caaRelease(rel.id))) { result = { cover: caaRelease(rel.id), coverSource: 'caa-release' }; break; }
      }
    }
    if (!result.cover) {
      const j = await getJson('https://api.deezer.com/search/album?limit=10&q='
        + encodeURIComponent(`artist:"${a.artist}" album:"${a.title}"`));
      const hit = ((j && j.data) || []).find(d =>
        norm(d.title) === norm(a.title) && norm(d.artist && d.artist.name || '') === norm(a.artist)
        && d.cover_big && !d.cover_big.includes('/cover//'));
      if (hit) result = { cover: hit.cover_big, coverSource: 'deezer' };
      await sleep(250);
    }
  }
  cache[key] = result;
  return result;
}

const slug = s => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');

async function main() {
  console.log('Reading the Wikipedia table…');
  const page = await getJson('https://en.wikipedia.org/w/api.php?action=parse&page=Wikipedia:WikiProject_Albums/500&prop=wikitext&format=json&formatversion=2');
  if (!page) throw new Error('Could not fetch the Wikipedia page');
  const albums = parseTable(page.parse.wikitext).sort((x, y) => x.rank - y.rank);
  const ranks = new Set(albums.map(a => a.rank));
  const gaps = Array.from({ length: 500 }, (_, i) => i + 1).filter(r => !ranks.has(r));
  console.log(`  ${albums.length} albums parsed${gaps.length ? `; ranks not found: ${gaps.join(', ')}` : ''}`);

  console.log('Resolving MusicBrainz IDs via Wikidata…');
  await resolveIds(albums);

  const out = [];
  let n = 0;
  for (const a of albums) {
    const mbid = cache[`mb:${cache[`qid:${a.article}`]}`] || null;
    const found = await findCover(a, mbid);
    // The ID is the MusicBrainz release group when there is one, so the same album is always the
    // same doc; otherwise a slug of artist and title.
    const id = mbid || `rs-${slug(`${a.artist}-${a.title}`)}`.slice(0, 40).replace(/-+$/, '');
    out.push({
      id,
      rank: a.rank,
      title: a.title,
      artist: a.artist,
      year: a.year,
      mbid,
      wikipedia: a.article,
      cover: found.cover,
      coverSource: found.coverSource,
    });
    if (++n % 25 === 0) { saveCache(); console.log(`  covers ${n}/${albums.length}`); }
  }
  saveCache();

  // What was found goes in albums.auto.json untouched; hand fixes (overrides.json) are laid over it
  // to make albums.json, which is what gets published. Rebuilding never loses a hand fix.
  const overrides = readJson(FILES.overrides, {});
  const additions = readJson(FILES.additions, []).filter(r => !out.some(o => o.id === r.id));
  const unknown = Object.keys(overrides).filter(id => !out.some(r => r.id === id) && !additions.some(r => r.id === id));
  if (unknown.length) console.log(`  Note: overrides for ids not in the list (kept, ignored): ${unknown.join(', ')}`);
  const final = mergeOverrides([...out, ...additions], overrides);
  writeJson(FILES.auto, out);
  writeJson(FILES.albums, final);
  fs.writeFileSync(FILES.missing, missingReport(final));

  const live = final.filter(r => !r.hidden);
  const missing = live.filter(r => !r.cover);
  const bySource = live.reduce((m, r) => ((m[r.coverSource || 'none'] = (m[r.coverSource || 'none'] || 0) + 1), m), {});
  console.log(`\nWrote ${final.length} albums to scripts/catalog/albums.json (${Object.keys(overrides).length} overrides).`);
  console.log('Covers by source:', bySource);
  console.log(`Missing: ${missing.length} (listed in scripts/catalog/missing-covers.txt)`);
  const dz = live.filter(r => r.coverSource === 'deezer');
  if (dz.length) console.log(`Deezer matches worth a glance (${dz.length}): ${dz.map(r => r.rank).join(', ')}`);
}

main().catch(e => { console.error(e); process.exit(1); });
