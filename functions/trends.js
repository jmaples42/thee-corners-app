/**
 * Reads the week's posts, counts what's trending (trendsCore.js) and writes the results:
 *
 *   trends/current                        the shared summary every signed-in person reads
 *   corners/{id}/trendStats/week          a Corner's most-answered drops, for its own members (and
 *                                         anyone, if the Corner is public)
 *   profiles/{uid}/trendNudges/current    "your drop is trending", for that person alone
 *
 * Only the admin key writes any of them. A run with dryRun set writes nothing and returns what it
 * would have written.
 */
const { computeTrends, withSamples, buildIndex, candidateArtists, WINDOW_DAYS, DAY } = require('./trendsCore');

let catalogCache = null;   // { version, albums }, kept while a warm instance lives

async function loadCatalog(db) {
  const meta = await db.doc('catalogBundle/meta').get();
  if (!meta.exists) return [];
  const { version, chunks } = meta.data();
  if (catalogCache && catalogCache.version === version) return catalogCache.albums;
  const snaps = await Promise.all(Array.from({ length: chunks }, (_, i) => db.doc(`catalogBundle/c${i}`).get()));
  const albums = snaps.flatMap(s => (s.exists ? JSON.parse(s.data().json) : []));
  catalogCache = { version, albums };
  return albums;
}

// Artist catalog records for just the names that came up (one read per artist found).
async function loadArtists(db, names) {
  const unique = [...new Set(names.filter(n => typeof n === 'string' && n.length > 0 && n.length <= 200))];
  const out = [];
  for (let i = 0; i < unique.length; i += 30) {
    const snap = await db.collection('artists').where('name', 'in', unique.slice(i, i + 30)).get();
    snap.docs.forEach(d => out.push(d.data()));
  }
  return out;
}

async function inBatches(items, size, fn) {
  const out = [];
  for (let i = 0; i < items.length; i += size) out.push(...(await Promise.all(items.slice(i, i + size).map(fn))));
  return out;
}

// Firestore hands maps back with their keys in its own order, so compare with the keys sorted.
const stable = v => (Array.isArray(v) ? v.map(stable)
  : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().map(k => [k, stable(v[k])])) : v);
const same = (a, b) => JSON.stringify(stable(a)) === JSON.stringify(stable(b));

async function runTrends(db, { now = Date.now(), dryRun = false } = {}) {
  const since = now - WINDOW_DAYS * DAY;
  const [cornerSnap, reportSnap, albums, seedSnap] = await Promise.all([
    db.collection('corners').get(),
    db.collectionGroup('reports').get(),
    loadCatalog(db),
    // Hand-made samples (scripts/trends/seed.js). No rule lets the app read this doc.
    db.doc('trendSeeds/current').get(),
  ]);
  const corners = cornerSnap.docs.map(d => ({ id: d.id, name: d.data().name || '', isPublic: d.data().isPublic === true }));

  const excludedPosts = new Set();
  const excludedUsers = new Set();
  reportSnap.docs.forEach(d => {
    const r = d.data();
    if (r.kind === 'post') excludedPosts.add(`${r.parentId}/${r.targetId}`);
    if (r.kind === 'user') excludedUsers.add(r.targetId);
  });

  const perCorner = await inBatches(corners, 20, c =>
    db.collection(`corners/${c.id}/posts`).where('createdAt', '>=', since).get()
      .then(s => s.docs.map(d => ({ id: d.id, cornerId: c.id, ...d.data() }))));
  const posts = perCorner.flat();

  const artists = await loadArtists(db, posts.flatMap(candidateArtists));
  const idx = buildIndex(albums, artists);
  const { trends, cornerDrops, nudges } = computeTrends({ corners, posts, excludedPosts, excludedUsers, idx, now });

  const seed = seedSnap.exists ? seedSnap.data() : null;
  const summary = { ...withSamples(trends, seed, idx), updatedAt: now };
  const counts = { corners: corners.length, posts: posts.length, cornerStats: cornerDrops.size, nudges: nudges.size };
  if (dryRun) return { summary, cornerDrops: Object.fromEntries(cornerDrops), nudges: Object.fromEntries(nudges), counts };

  const writer = db.bulkWriter();
  writer.set(db.doc('trends/current'), summary);

  // Corner stats: write the ones that changed, delete the ones with nothing this week.
  const oldStats = await db.collectionGroup('trendStats').get();
  const oldStatsByCorner = new Map(oldStats.docs.map(d => [d.ref.parent.parent.id, d]));
  for (const [cornerId, drops] of cornerDrops) {
    const old = oldStatsByCorner.get(cornerId);
    if (!old || !same(old.data().topDrops, drops)) writer.set(db.doc(`corners/${cornerId}/trendStats/week`), { topDrops: drops, updatedAt: now });
  }
  for (const [cornerId, d] of oldStatsByCorner) if (!cornerDrops.has(cornerId)) writer.delete(d.ref);

  const oldNudges = await db.collectionGroup('trendNudges').get();
  const oldNudgeByUid = new Map(oldNudges.docs.map(d => [d.ref.parent.parent.id, d]));
  for (const [uid, n] of nudges) {
    const old = oldNudgeByUid.get(uid);
    const { updatedAt: _u, ...was } = old ? old.data() : {};
    if (!old || !same(was, n)) writer.set(db.doc(`profiles/${uid}/trendNudges/current`), { ...n, updatedAt: now });
  }
  for (const [uid, d] of oldNudgeByUid) if (!nudges.has(uid)) writer.delete(d.ref);

  await writer.close();
  return { counts };
}

module.exports = { runTrends };
