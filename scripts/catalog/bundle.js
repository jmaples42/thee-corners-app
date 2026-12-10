/**
 * The catalog as a few big documents, so the app downloads (and caches) it in a handful of reads
 * instead of one read per album. Written by publish.js next to the per-album docs, which stay as
 * they are (album pages and reviews use them).
 *
 *   catalogBundle/meta   { version, chunks, count, updatedAt }
 *   catalogBundle/c0 … c{chunks-1}   { i, json }   json = a JSON array of albums, in rank order
 *
 * The version is a hash of the content: the app keeps its copy while the version is unchanged, and
 * downloads the chunks again when it moves. Each chunk is a string field (not a list of maps) so
 * Firestore has nothing to index inside it, and stays under the 1 MiB document limit.
 */
const crypto = require('crypto');

const MAX_BYTES = 700 * 1024;   // per chunk, well under Firestore's 1 MiB

// Only what the app reads, without empty fields.
function slim(a) {
  const out = {};
  for (const k of ['id', 'rank', 'title', 'artist', 'year', 'cover', 'label', 'lists', 'genres', 'releaseDate']) {
    if (a[k] !== null && a[k] !== undefined && !(Array.isArray(a[k]) && !a[k].length)) out[k] = a[k];
  }
  return out;
}

function buildBundle(albums, maxBytes = MAX_BYTES) {
  const rows = albums.filter(a => !a.hidden).map(slim).sort((x, y) => x.rank - y.rank);
  const chunks = [];
  let cur = [], size = 2;
  for (const r of rows) {
    const bytes = Buffer.byteLength(JSON.stringify(r)) + 1;
    if (cur.length && size + bytes > maxBytes) { chunks.push(cur); cur = []; size = 2; }
    cur.push(r); size += bytes;
  }
  if (cur.length) chunks.push(cur);
  const jsons = chunks.map(c => JSON.stringify(c));
  const version = crypto.createHash('sha1').update(jsons.join('\n')).digest('hex').slice(0, 12);
  return { meta: { version, chunks: jsons.length, count: rows.length }, chunks: jsons };
}

module.exports = { buildBundle, slim, MAX_BYTES };
