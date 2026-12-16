/**
 * What's trending across Corners this week: the counting, with no database in sight (trends.js reads
 * and writes; tests/trends.test.js runs this on made-up posts).
 *
 * The trust rules, all enforced here:
 *  - Trends count Corners, never people. An artist, album or sound shows only once it turned up in at
 *    least MIN_CORNERS different Corners, posted by at least MIN_PEOPLE different people, so nothing
 *    reveals what one small group is listening to. Only the number of Corners is published.
 *  - Names come from Corners' own catalog (albums and artists), never from what someone typed: a
 *    link's title is only used to find the catalog entry it matches.
 *  - Sounds (genres and moods) come from the music that was posted, never from message text.
 *  - A drop is shown in full (who, what they wrote, which Corner) only where it already could be seen:
 *    public Corners' drops go in the shared summary; a private Corner's go in a doc only its members
 *    can read.
 *  - Anything anyone reported, and everything by anyone reported as a person, is left out.
 *
 * Samples: until there's enough activity, a hand-made list (trendSeeds/current, see
 * scripts/trends/seed.json) fills the slots real trends leave empty. Real entries always keep their
 * place; samples only fill what's left, so they drop out by themselves as real activity grows.
 */

const DAY = 86400000;
const WINDOW_DAYS = 7;
const MIN_CORNERS = 3;
const MIN_PEOPLE = 3;
const LIST_SIZE = 10;
const CORNER_TOP_DROPS = 3;
const PUBLIC_TOP_DROPS = 10;
const HOT_TAKES = 5;
const HOT_TAKE_MIN_CHARS = 20;   // "lol" isn't a take
const TEXT_MAX = 200;

// For matching only: lower case, no accents, no "(Deluxe Edition)" or "[Remastered]", no "feat. …",
// "&" read as "and", no punctuation, no leading "the".
function norm(s) {
  return String(s || '')
    .normalize('NFKD').replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/\s*[([][^)\]]*[)\]]/g, ' ')
    .replace(/\s+(feat\.?|ft\.?|featuring)\s.*$/, '')
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .replace(/^the\s+/, '');
}

// "Artist - Title" (Apple Music and Bandcamp drops are saved that way; many YouTube videos too).
function splitDash(t) {
  const m = String(t || '').match(/^(.+?)\s+[-–—]\s+(.+)$/);
  return m ? { artist: m[1].trim(), title: m[2].trim() } : null;
}
// "Title by Artist" (SoundCloud).
function splitBy(t) {
  const s = String(t || '');
  const i = s.lastIndexOf(' by ');
  return i > 0 && i + 4 < s.length ? { title: s.slice(0, i).trim(), artist: s.slice(i + 4).trim() } : null;
}

/**
 * albums: catalog albums ({ id, title, artist, cover?, genres? }).
 * artists: catalog artists ({ name, genres?, moods? }); album artists are known too, with no moods.
 */
function buildIndex(albums, artists) {
  const albumById = new Map();
  const albumsByTitle = new Map();
  const albumByArtistTitle = new Map();
  const artistByName = new Map();
  const coverByArtist = new Map();   // the best-ranked album cover each artist has
  const ranked = [...(albums || [])].sort((x, y) => (x && x.rank || 1e9) - (y && y.rank || 1e9));
  for (const a of ranked) if (a && a.cover && a.artist && !coverByArtist.has(norm(a.artist))) coverByArtist.set(norm(a.artist), a.cover);
  for (const a of albums || []) {
    if (!a || !a.id || !a.title) continue;
    albumById.set(a.id, a);
    const t = norm(a.title);
    if (!albumsByTitle.has(t)) albumsByTitle.set(t, []);
    albumsByTitle.get(t).push(a);
    albumByArtistTitle.set(`${norm(a.artist)}|${t}`, a);
    const n = norm(a.artist);
    if (n && !artistByName.has(n)) artistByName.set(n, { name: a.artist, genres: a.genres || [], moods: [] });
  }
  for (const r of artists || []) {
    if (!r || !r.name) continue;
    // The artist catalog's own record wins over one pieced together from an album.
    artistByName.set(norm(r.name), { name: r.name, genres: r.genres || [], moods: r.moods || [] });
  }
  return { albumById, albumsByTitle, albumByArtistTitle, artistByName, coverByArtist };
}

// The artist names a post might be about, as typed by a service (not by a person). trends.js looks
// these up in the artist catalog before calling computeTrends.
function candidateArtists(post) {
  if (post.kind === 'text') return post.album && post.album.artist ? [post.album.artist] : [];
  const m = post.linkMeta || {};
  const out = [];
  if (m.channel) out.push(String(m.channel).replace(/\s+-\s+Topic$/i, ''));
  const dash = splitDash(m.title);
  if (dash) out.push(dash.artist);
  if (m.source === 'soundcloud') { const by = splitBy(m.title); if (by) out.push(by.artist); }
  return out.filter(Boolean);
}

// What a post is about: { artist?: catalog artist, album?: catalog album }. Unknown names count for nothing.
function resolve(post, idx) {
  let artistName = null;
  let title = null;
  let album = null;
  if (post.kind === 'text') {
    if (!post.album) return {};
    album = idx.albumById.get(post.album.id) || null;
    artistName = post.album.artist;
    title = post.album.title;
  } else {
    const m = post.linkMeta || {};
    const source = m.source;
    if (source === 'corners') {
      album = idx.albumById.get(m.albumId) || null;
      artistName = m.channel;
      title = m.title;
    } else if (source === 'apple' || source === 'bandcamp') {
      const d = splitDash(m.title);
      if (d) { artistName = d.artist; title = d.title; }
    } else if (source === 'soundcloud') {
      const b = splitBy(m.title);
      if (b) { artistName = b.artist; title = b.title; }
    } else if (source === 'spotify') {
      // Spotify's preview gives the title alone; an album link counts if exactly one catalog album has it.
      const url = String(m.url || post.link || '');
      if (/\/album\//.test(url)) {
        const hits = idx.albumsByTitle.get(norm(m.title)) || [];
        if (hits.length === 1) album = hits[0];
      }
    } else if (source === 'youtube') {
      const ch = String(m.channel || '');
      const d = splitDash(m.title);
      if (/\s+-\s+Topic$/i.test(ch)) { artistName = ch.replace(/\s+-\s+Topic$/i, ''); title = m.title; }
      else if (d) { artistName = d.artist; title = d.title; }
    }
  }
  if (!album && artistName && title) album = idx.albumByArtistTitle.get(`${norm(artistName)}|${norm(title)}`) || null;
  if (album) artistName = album.artist;
  const artist = artistName ? idx.artistByName.get(norm(artistName)) || null : null;
  return { artist, album };
}

// People who answered a drop, by reacting or replying, not counting its author.
function engagers(post, repliersByPost) {
  const who = new Set();
  for (const uids of Object.values(post.reactions || {})) for (const u of uids || []) who.add(u);
  for (const u of repliersByPost.get(`${post.cornerId}/${post.id}`) || []) who.add(u);
  who.delete(post.uid);
  return who.size;
}

// A drop as the app shows it: what was shared, who shared it, and how many answered.
function dropSummary(post, score, corner) {
  const out = {
    cornerId: post.cornerId,
    postId: post.id,
    uid: post.uid,
    username: String(post.username || ''),
    text: String(post.text || '').slice(0, TEXT_MAX),
    createdAt: post.createdAt,
    score,
  };
  if (corner) out.cornerName = corner.name;
  if (post.kind === 'text') {
    const a = post.album;
    out.album = { id: a.id, title: a.title, artist: a.artist, ...(a.cover ? { cover: a.cover } : {}) };
  } else {
    const m = post.linkMeta || {};
    out.link = String(post.link || '');
    out.linkMeta = {
      source: m.source || 'other',
      title: String(m.title || ''),
      url: String(m.url || post.link || ''),
      ...(m.thumbnail ? { thumbnail: m.thumbnail } : {}),
      ...(m.channel ? { channel: m.channel } : {}),
      ...(m.albumId ? { albumId: m.albumId } : {}),
    };
  }
  return out;
}

// A hot take as the app shows it: the words, who said them, and where.
function takeSummary(post, score, corner) {
  return {
    cornerId: post.cornerId,
    cornerName: corner.name,
    postId: post.id,
    uid: post.uid,
    username: String(post.username || ''),
    text: String(post.text || '').trim().slice(0, TEXT_MAX),
    createdAt: post.createdAt,
    score,
  };
}

const byStrength = (a, b) => b.corners.size - a.corners.size || b.people.size - a.people.size || b.last - a.last;

/**
 * corners: [{ id, name, isPublic }]
 * posts: every post from the window, each with its cornerId (older ones are ignored).
 * excludedPosts: Set of `${cornerId}/${postId}` someone reported; excludedUsers: Set of uids someone reported.
 * Returns { trends, cornerDrops: Map(cornerId -> drops), nudges: Map(uid -> nudge) }.
 */
function computeTrends({ corners, posts, excludedPosts = new Set(), excludedUsers = new Set(), idx, now = Date.now() }) {
  const since = now - WINDOW_DAYS * DAY;
  const cornerById = new Map(corners.map(c => [c.id, c]));
  const live = posts.filter(p =>
    p && p.cornerId && cornerById.has(p.cornerId) && typeof p.createdAt === 'number' && p.createdAt >= since
    && p.uid && !excludedUsers.has(p.uid) && !excludedPosts.has(`${p.cornerId}/${p.id}`));

  const repliersByPost = new Map();
  for (const p of live) {
    if (!p.replyToId) continue;
    const k = `${p.cornerId}/${p.replyToId}`;
    if (!repliersByPost.has(k)) repliersByPost.set(k, new Set());
    repliersByPost.get(k).add(p.uid);
  }

  const tallies = { artist: new Map(), album: new Map(), topic: new Map() };
  const bump = (kind, key, base, p) => {
    const m = tallies[kind];
    if (!m.has(key)) m.set(key, { ...base, corners: new Set(), people: new Set(), last: 0, by: new Map() });
    const t = m.get(key);
    t.corners.add(p.cornerId);
    t.people.add(p.uid);
    t.last = Math.max(t.last, p.createdAt);
    if (!t.by.has(p.uid)) t.by.set(p.uid, p);
    return t;
  };

  // Drops and takes: anything that shares music. Plain messages are conversation and stay out.
  const shares = live.filter(p => (p.kind === 'text' ? !!p.album : !!(p.linkMeta || p.link)));
  for (const p of shares) {
    const { artist, album } = resolve(p, idx);
    if (album) bump('album', album.id, { id: album.id, title: album.title, artist: album.artist, cover: album.cover }, p);
    if (artist) {
      const t = bump('artist', norm(artist.name), { name: artist.name }, p);
      if (album && album.cover && p.createdAt >= (t.coverAt || 0)) { t.cover = album.cover; t.coverAt = p.createdAt; }
    }
    const genres = (album && album.genres && album.genres.length ? album.genres : (artist && artist.genres) || []).slice(0, 2);
    const moods = ((artist && artist.moods) || []).slice(0, 2);
    for (const g of genres) bump('topic', `g:${norm(g)}`, { name: g, kind: 'genre' }, p);
    for (const m of moods) bump('topic', `m:${norm(m)}`, { name: m, kind: 'mood' }, p);
  }

  const trending = kind => [...tallies[kind].values()]
    .filter(t => t.corners.size >= MIN_CORNERS && t.people.size >= MIN_PEOPLE)
    .sort(byStrength)
    .slice(0, LIST_SIZE);
  const top = { artist: trending('artist'), album: trending('album'), topic: trending('topic') };

  const albums = top.album.map(t => ({ id: t.id, title: t.title, artist: t.artist, ...(t.cover ? { cover: t.cover } : {}), corners: t.corners.size }));
  const artists = top.artist.map(t => ({ name: t.name, ...(t.cover ? { cover: t.cover } : {}), corners: t.corners.size }));
  const sounds = top.topic.map(t => ({ name: t.name, kind: t.kind, corners: t.corners.size }));

  // Top drops: ones other people answered, most answered first.
  const scored = shares
    .map(p => ({ p, score: engagers(p, repliersByPost) }))
    .filter(x => x.score >= 1)
    .sort((a, b) => b.score - a.score || b.p.createdAt - a.p.createdAt);
  const cornerDrops = new Map();
  for (const { p, score } of scored) {
    const list = cornerDrops.get(p.cornerId) || [];
    if (list.length < CORNER_TOP_DROPS) list.push(dropSummary(p, score));
    cornerDrops.set(p.cornerId, list);
  }
  const publicDrops = scored
    .filter(({ p }) => cornerById.get(p.cornerId).isPublic === true)
    .slice(0, PUBLIC_TOP_DROPS)
    .map(({ p, score }) => dropSummary(p, score, cornerById.get(p.cornerId)));

  // Hot takes: things said in public Corners (not replies, which need their context) that other
  // people answered, most answered first. Public Corners can already be read by anyone signed in.
  const publicTakes = live
    .filter(p => p.kind === 'text' && !p.replyToId && cornerById.get(p.cornerId).isPublic === true
      && String(p.text || '').trim().length >= HOT_TAKE_MIN_CHARS)
    .map(p => ({ p, score: engagers(p, repliersByPost) }))
    .filter(x => x.score >= 1)
    .sort((a, b) => b.score - a.score || b.p.createdAt - a.p.createdAt)
    .slice(0, HOT_TAKES)
    .map(({ p, score }) => takeSummary(p, score, cornerById.get(p.cornerId)));

  // A private note for each person whose drop helped something trend: their strongest one.
  const nudges = new Map();
  const offer = (uid, n) => {
    const cur = nudges.get(uid);
    if (!cur || n.corners > cur.corners || (n.corners === cur.corners && n.kind === 'album' && cur.kind !== 'album')) nudges.set(uid, n);
  };
  for (const t of top.album) {
    for (const uid of t.by.keys()) {
      offer(uid, { kind: 'album', albumId: t.id, title: t.title, artist: t.artist, ...(t.cover ? { cover: t.cover } : {}), corners: t.corners.size });
    }
  }
  for (const t of top.artist) {
    for (const uid of t.by.keys()) offer(uid, { kind: 'artist', title: t.name, ...(t.cover ? { cover: t.cover } : {}), corners: t.corners.size });
  }

  return {
    // topics (conversation topics) have no real source yet: only samples fill them, see withSamples.
    trends: { windowDays: WINDOW_DAYS, minCorners: MIN_CORNERS, artists, albums, sounds, topics: [], publicDrops, publicTakes },
    cornerDrops,
    nudges,
  };
}

// Real entries keep their place; samples (highest count first) fill what's left, never repeating a
// real one; then the whole list is ordered by count.
function fill(real, samples, key) {
  const taken = new Set(real.map(key));
  const extra = samples.filter(x => !taken.has(key(x))).sort((a, b) => b.corners - a.corners)
    .slice(0, Math.max(0, LIST_SIZE - real.length));
  return [...real, ...extra].sort((a, b) => b.corners - a.corners);
}

const count = n => (Number.isInteger(n) && n > 0 && n < 10000 ? n : null);

/**
 * seed: { artists: [{ name, corners }], albums: [{ artist, title, corners }],
 *         topics: [{ name, corners }], sounds: [{ name, kind: 'genre'|'mood', corners }],
 *         hotTakes: [{ text, username, cornerName }] }
 * Artists get the catalog's spelling and a cover when the catalog knows them; an album counts only
 * when it is in the catalog (it has to open an album page).
 */
function withSamples(trends, seed, idx) {
  if (!seed) return trends;
  const artists = (seed.artists || []).filter(a => a && a.name && count(a.corners)).map(a => {
    const known = idx.artistByName.get(norm(a.name));
    const cover = idx.coverByArtist.get(norm(a.name));
    return { name: known ? known.name : String(a.name), ...(cover ? { cover } : {}), corners: a.corners };
  });
  const albums = (seed.albums || []).filter(a => a && count(a.corners)).map(a => {
    const hit = idx.albumByArtistTitle.get(`${norm(a.artist)}|${norm(a.title)}`);
    return hit ? { id: hit.id, title: hit.title, artist: hit.artist, ...(hit.cover ? { cover: hit.cover } : {}), corners: a.corners } : null;
  }).filter(Boolean);
  const topics = (seed.topics || []).filter(t => t && t.name && count(t.corners)).map(t => ({ name: String(t.name).slice(0, 60), corners: t.corners }));
  const sounds = (seed.sounds || []).filter(t => t && t.name && count(t.corners))
    .map(t => ({ name: String(t.name).slice(0, 60), kind: t.kind === 'mood' ? 'mood' : 'genre', corners: t.corners }));
  // Sample takes are made up, so they never link to a profile or a Corner: a real person who later
  // takes that handle (or a Corner with that name) must never have invented words pinned on them.
  const takes = (seed.hotTakes || []).filter(t => t && t.text && t.username).map((t, i) => ({
    postId: `sample-${i}`,
    text: String(t.text).slice(0, TEXT_MAX),
    username: String(t.username).slice(0, 40),
    cornerName: String(t.cornerName || '').slice(0, 40),
    score: 0,
    createdAt: 0,
  }));
  const realTakes = trends.publicTakes || [];
  return {
    ...trends,
    publicTakes: [...realTakes, ...takes].slice(0, Math.max(HOT_TAKES, realTakes.length)),
    artists: fill(trends.artists, artists, a => norm(a.name)),
    albums: fill(trends.albums, albums, a => a.id),
    topics: fill(trends.topics || [], topics, t => norm(t.name)),
    sounds: fill(trends.sounds || [], sounds, t => `${t.kind}:${norm(t.name)}`),
  };
}

module.exports = {
  computeTrends, withSamples, buildIndex, candidateArtists, resolve, norm, splitDash, splitBy,
  WINDOW_DAYS, MIN_CORNERS, MIN_PEOPLE, DAY,
};
