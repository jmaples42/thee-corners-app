/**
 * Reading a "best albums of the year" list (or any pasted list of albums) into entries the
 * catalog editor can match to MusicBrainz. Pure functions except fetchPage; see the tests in
 * tests/importParse.test.js.
 *
 * What it takes from a page is only the facts a list is made of: rank, artist, album title.
 * No review text, no images. It fetches one page per import, says who it is in the User-Agent,
 * and refuses pages the site's robots.txt disallows.
 */
const UA = 'Mozilla/5.0 (compatible; CornersCatalogBuilder/0.1; album list import)';

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', rsquo: '\u2019', lsquo: '\u2018', ndash: '\u2013', mdash: '\u2014' };
const decode = s => s
  .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
  .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
  .replace(/&([a-z]+);/gi, (m, n) => ENTITIES[n.toLowerCase()] ?? m);
const text = html => decode(html.replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ').trim();

// Words that appear as headings on a page but aren't albums.
const NOT_ALBUMS = /^(comments?|related|more|share|newsletter|sign up|subscribe|advertisement|about|contact)\b/i;

// "Artist: <em>Album</em>" (the italic marks the album), else split "Artist: Album" / "Artist – Album".
function splitHeading(inner, artistFirst = true) {
  const em = inner.match(/<(?:em|i)[^>]*>([\s\S]*?)<\/(?:em|i)>/i);
  if (em) {
    const title = text(em[1]);
    const rest = text(inner.slice(0, em.index) + ' ' + inner.slice(em.index + em[0].length)).replace(/[\s:\u2013\u2014-]+$/, '').trim();
    if (title && rest) return { artist: rest, title };
  }
  return splitLine(text(inner), artistFirst);
}

// One line of "Artist – Album" in any of the usual separators, or "Album by Artist".
function splitLine(line, artistFirst = true) {
  const by = line.match(/^(.+?)\s+by\s+(.+)$/i);
  if (by && !artistFirst) return { title: by[1].trim(), artist: by[2].trim() };
  const m = line.match(/^(.+?)(?:\s[\u2013\u2014-]\s|:\s)(.+)$/);
  if (!m) return null;
  const [a, b] = [m[1].trim(), m[2].trim()];
  return artistFirst ? { artist: a, title: b } : { artist: b, title: a };
}

// A web page. Tries, in order: a rank marker followed by an <h2> (Pitchfork's layout), any
// <h2>/<h3> shaped like "Artist: Album", then a schema.org ItemList.
function parsePage(html) {
  const title = (html.match(/<title>([\s\S]*?)<\/title>/i) || [])[1];
  const pageTitle = title ? text(title) : '';
  const clean = list => {
    const seen = new Set();
    return list.filter(e => e && e.artist && e.title && !NOT_ALBUMS.test(e.artist) && !seen.has(`${e.artist}|${e.title}`) && seen.add(`${e.artist}|${e.title}`));
  };

  const ranked = [];
  // The rank sits in its own element just before the heading: a role="heading" div or a bare <h2>12.</h2>.
  const re = /(?:role="heading"[^>]*>|<h[23][^>]*>)\s*(\d{1,3})\.?\s*<\/(?:div|h[23])>\s*<h[23][^>]*>([\s\S]*?)<\/h[23]>/g;
  for (let m; (m = re.exec(html));) {
    const e = splitHeading(m[2]);
    if (e) ranked.push({ rank: Number(m[1]), ...e });
  }
  if (ranked.length >= 3) return { pageTitle, entries: clean(ranked) };

  const headings = [];
  const hre = /<h[23][^>]*>([\s\S]*?)<\/h[23]>/g;
  for (let m; (m = hre.exec(html));) {
    const t = text(m[1]);
    const num = t.match(/^(\d{1,3})[.)]\s+/);
    const e = splitHeading(num ? m[1].replace(/^\s*\d{1,3}[.)]\s+/, '') : m[1]);
    if (e) headings.push({ rank: num ? Number(num[1]) : null, ...e });
  }
  if (headings.length >= 3) return { pageTitle, entries: clean(headings) };

  const ld = [];
  const lre = /<script[^>]+application\/ld\+json[^>]*>([\s\S]*?)<\/script>/g;
  for (let m; (m = lre.exec(html));) {
    try {
      const j = JSON.parse(m[1]);
      for (const node of [].concat(j, j['@graph'] || [])) {
        if (node && node.itemListElement) {
          node.itemListElement.forEach((it, i) => {
            const name = (it.item && it.item.name) || it.name;
            const e = name && splitLine(String(name));
            if (e) ld.push({ rank: it.position || i + 1, ...e });
          });
        }
      }
    } catch { /* not JSON we understand */ }
  }
  return { pageTitle, entries: clean(ld) };
}

// Pasted text: one album per line, optional leading "12." rank.
function parseText(input, artistFirst = true) {
  const out = [];
  for (const raw of input.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    const num = line.match(/^(\d{1,3})[.)]\s*(.+)$/);
    const e = splitLine(num ? num[2] : line, artistFirst);
    if (e) out.push({ rank: num ? Number(num[1]) : null, ...e });
  }
  return out;
}

// ── robots.txt ──────────────────────────────────────────────────────────────────────────────
// Longest matching rule wins; Allow beats Disallow on a tie (the standard reading). Only the
// "*" group is consulted since this tool has no product token of its own.
function robotsAllows(robotsTxt, pathAndQuery) {
  const rules = [];
  let agents = [], newGroup = true;
  for (const raw of robotsTxt.split(/\r?\n/)) {
    const line = raw.replace(/#.*/, '').trim();
    const m = line.match(/^([A-Za-z-]+)\s*:\s*(.*)$/);
    if (!m) continue;
    const key = m[1].toLowerCase(), val = m[2].trim();
    if (key === 'user-agent') {
      if (newGroup) { agents = []; newGroup = false; }
      agents.push(val);
    } else if (key === 'allow' || key === 'disallow') {
      newGroup = true;
      if (agents.includes('*') && val) rules.push({ allow: key === 'allow', pattern: val });
    }
  }
  const toRe = p => new RegExp('^' + p.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\\\$$/, '$'));
  let best = null;
  for (const r of rules) {
    if (!toRe(r.pattern).test(pathAndQuery)) continue;
    if (!best || r.pattern.length > best.pattern.length || (r.pattern.length === best.pattern.length && r.allow)) best = r;
  }
  return !best || best.allow;
}

async function fetchPage(url) {
  const u = new URL(url);
  if (u.protocol !== 'https:') throw new Error('Only https:// pages');
  try {
    const robots = await fetch(`${u.origin}/robots.txt`, { headers: { 'User-Agent': UA } });
    if (robots.ok && !robotsAllows(await robots.text(), u.pathname + u.search)) {
      throw new Error(`${u.host}'s robots.txt asks automated tools not to read that page. Paste the list instead.`);
    }
  } catch (e) {
    if (/robots\.txt/.test(e.message)) throw e;   // a robots.txt we couldn't fetch is not a refusal
  }
  const res = await fetch(url, { headers: { 'User-Agent': UA, Accept: 'text/html' }, redirect: 'follow' });
  if (!res.ok) throw new Error(`${u.host} answered ${res.status}. Paste the list instead.`);
  return res.text();
}

// Same album under another store's naming ("(Deluxe)" tails, a leading "The", accents, punctuation).
const fold = x => x.toLowerCase().replace(/[ıøłđßæœ]/g, c => ({ 'ı': 'i', 'ø': 'o', 'ł': 'l', 'đ': 'd', 'ß': 'ss', 'æ': 'ae', 'œ': 'oe' })[c])
  .normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/['\u2018\u2019`]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
const albumKey = (title, artist) =>
  `${fold(title.replace(/\s*[([][^)\]]*[)\]]/g, '')).replace(/^the /, '')}|${fold(artist).replace(/^the /, '')}`;
const sameAlbum = (a, b) => albumKey(a.title, a.artist) === albumKey(b.title, b.artist);

module.exports = { fold, albumKey, sameAlbum, parsePage, parseText, splitHeading, splitLine, robotsAllows, fetchPage, decode, text };
