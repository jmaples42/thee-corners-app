// Run with: npm run test:trends
const { test } = require('node:test');
const assert = require('node:assert');
const { computeTrends, withSamples, buildIndex, candidateArtists, resolve, norm, DAY } = require('../functions/trendsCore');

const NOW = Date.UTC(2026, 11, 16, 18);
const ALBUMS = [
  { id: 'loveless', title: 'Loveless', artist: 'My Bloody Valentine', cover: 'https://x/loveless.jpg', genres: ['Shoegaze', 'Noise Pop'] },
  { id: 'blonde', title: 'Blonde', artist: 'Frank Ocean', cover: 'https://x/blonde.jpg', genres: ['Alternative R&B'] },
  { id: 'revolver', title: 'Revolver', artist: 'The Beatles', genres: ['Pop Rock'] },
  { id: 'blonde2', title: 'Blonde', artist: 'Someone Else' },
];
const ARTISTS = [{ name: 'My Bloody Valentine', genres: ['Shoegaze'], moods: ['Dreamy', 'Hazy'] }];
const idx = buildIndex(ALBUMS, ARTISTS);

const corners = [
  { id: 'c1', name: 'Northern Soul', isPublic: false },
  { id: 'c2', name: 'Drive Time', isPublic: false },
  { id: 'c3', name: 'Open Mic', isPublic: true },
  { id: 'c4', name: 'Tiny', isPublic: false },
];
let n = 0;
const drop = (cornerId, uid, meta, extra = {}) => ({
  id: `p${n++}`, cornerId, uid, username: uid, text: 'listen', link: meta.url || '', linkMeta: meta,
  reactions: {}, createdAt: NOW - DAY, ...extra,
});
const take = (cornerId, uid, album, extra = {}) => ({
  id: `p${n++}`, cornerId, uid, username: uid, text: 'my take', kind: 'text', album, reactions: {}, createdAt: NOW - DAY, ...extra,
});
const catalog = id => ({ source: 'corners', albumId: id, title: ALBUMS.find(a => a.id === id).title, channel: ALBUMS.find(a => a.id === id).artist, url: `corners://album/${id}` });

test('names are matched loosely but only to the catalog', () => {
  assert.equal(norm('The Beatles'), 'beatles');
  assert.equal(norm('Loveless (Remastered) '), 'loveless');
  assert.equal(norm('Beyoncé & Jay-Z'), 'beyonce and jay z');
  assert.equal(resolve(drop('c1', 'a', { source: 'apple', title: 'My Bloody Valentine - Loveless', url: 'https://music.apple.com/x' }), idx).album.id, 'loveless');
  assert.equal(resolve(drop('c1', 'a', { source: 'youtube', title: 'Only Shallow', channel: 'My Bloody Valentine - Topic' }), idx).artist.name, 'My Bloody Valentine');
  // A Spotify album link counts only when exactly one catalog album has that title.
  assert.equal(resolve(drop('c1', 'a', { source: 'spotify', title: 'Revolver', url: 'https://open.spotify.com/album/1' }), idx).album.id, 'revolver');
  assert.equal(resolve(drop('c1', 'a', { source: 'spotify', title: 'Blonde', url: 'https://open.spotify.com/album/2' }), idx).album, undefined);
  assert.equal(resolve(drop('c1', 'a', { source: 'spotify', title: 'Revolver', url: 'https://open.spotify.com/track/3' }), idx).album, undefined);
  // Something nobody catalogued (here, a person's own channel) is never a name.
  const r = resolve(drop('c1', 'a', { source: 'youtube', title: 'Our band - live at my house', channel: 'jons cam' }), idx);
  assert.equal(r.artist, null);
  assert.deepEqual(candidateArtists(take('c1', 'a', { id: 'blonde', title: 'Blonde', artist: 'Frank Ocean' })), ['Frank Ocean']);
});

test('something trends only in 3+ Corners from 3+ people, and only the number of Corners is shown', () => {
  const posts = [
    drop('c1', 'ann', catalog('loveless')),
    drop('c2', 'ben', { source: 'apple', title: 'My Bloody Valentine - Loveless', url: 'https://music.apple.com/a' }),
    take('c3', 'cat', { id: 'loveless', title: 'Loveless', artist: 'My Bloody Valentine' }),
    // Blonde: three Corners, but one person posted it in all three.
    drop('c1', 'dan', catalog('blonde')), drop('c2', 'dan', catalog('blonde')), drop('c4', 'dan', catalog('blonde')),
    // Revolver: three people, but all in two Corners.
    drop('c1', 'ann', catalog('revolver')), drop('c1', 'ben', catalog('revolver')), drop('c2', 'cat', catalog('revolver')),
  ];
  const { trends } = computeTrends({ corners, posts, idx, now: NOW });
  assert.deepEqual(trends.albums.map(a => a.id), ['loveless']);
  assert.deepEqual(trends.albums[0], { id: 'loveless', title: 'Loveless', artist: 'My Bloody Valentine', cover: 'https://x/loveless.jpg', corners: 3 });
  assert.deepEqual(trends.artists.map(a => [a.name, a.corners]), [['My Bloody Valentine', 3]]);
  // Sounds come from the music: the album's genres and the artist's moods.
  assert.deepEqual(trends.sounds.map(t => t.name).sort(), ['Dreamy', 'Hazy', 'Noise Pop', 'Shoegaze']);
  // Nothing in the shared summary names a person or a private Corner.
  const shared = JSON.stringify({ ...trends, publicDrops: [] });
  for (const word of ['ann', 'ben', 'cat', 'dan', 'Northern Soul', 'Drive Time', 'Tiny', 'c1', 'c2', 'c4']) {
    assert.ok(!shared.includes(`"${word}"`), `summary mentions ${word}`);
  }
});

test('reported posts, reported people and old posts do not count', () => {
  const posts = [
    drop('c1', 'ann', catalog('loveless')),
    drop('c2', 'ben', catalog('loveless')),
    drop('c3', 'cat', catalog('loveless')),
  ];
  const base = { corners, posts, idx, now: NOW };
  assert.equal(computeTrends(base).trends.albums.length, 1);
  assert.equal(computeTrends({ ...base, excludedPosts: new Set([`c3/${posts[2].id}`]) }).trends.albums.length, 0);
  assert.equal(computeTrends({ ...base, excludedUsers: new Set(['ben']) }).trends.albums.length, 0);
  assert.equal(computeTrends({ ...base, now: NOW + 7 * DAY }).trends.albums.length, 0);
});

test('top drops: answered by others; public ones are shared, private ones stay with their Corner', () => {
  const priv = drop('c1', 'ann', catalog('blonde'), { reactions: { '🔥': ['ben', 'ann'] } });
  const pub = drop('c3', 'cat', catalog('loveless'), { reactions: { '🔥': ['ann'] } });
  const reply = { id: `p${n++}`, cornerId: 'c3', uid: 'dan', username: 'dan', text: 'yes', kind: 'text', replyToId: pub.id, reactions: {}, createdAt: NOW - 1000 };
  const selfOnly = drop('c3', 'eve', catalog('revolver'), { reactions: { '🔥': ['eve'] } });
  const { trends, cornerDrops } = computeTrends({ corners, posts: [priv, pub, reply, selfOnly], idx, now: NOW });
  assert.deepEqual(trends.publicDrops.map(d => [d.postId, d.score, d.cornerName]), [[pub.id, 2, 'Open Mic']]);
  assert.deepEqual(cornerDrops.get('c1').map(d => [d.postId, d.score]), [[priv.id, 1]]);
  assert.equal(cornerDrops.get('c1')[0].cornerName, undefined);
  assert.ok(!JSON.stringify(trends).includes(priv.id));
});

test('each person who helped something trend gets one private note: their strongest', () => {
  const posts = [
    drop('c1', 'ann', catalog('loveless')), drop('c2', 'ben', catalog('loveless')), drop('c3', 'cat', catalog('loveless')),
    drop('c4', 'ann', catalog('loveless')),
  ];
  const { nudges } = computeTrends({ corners, posts, idx, now: NOW });
  assert.deepEqual([...nudges.keys()].sort(), ['ann', 'ben', 'cat']);
  assert.deepEqual(nudges.get('ann'), { kind: 'album', albumId: 'loveless', title: 'Loveless', artist: 'My Bloody Valentine', cover: 'https://x/loveless.jpg', corners: 4 });
});

test('samples fill only the slots real trends leave, with catalog spelling and covers', () => {
  const seed = {
    artists: [{ name: 'my bloody valentine', corners: 20 }, { name: 'Frankie Valli', corners: 8 }, { name: 'Frank Ocean', corners: 9 }, { name: 'Nobody', corners: 0 }],
    albums: [{ artist: 'Frank Ocean', title: 'Blonde', corners: 6 }, { artist: 'Not Catalogued', title: 'X', corners: 9 }],
    topics: [{ name: 'Ticketing reform', corners: 11 }, { name: 'Charli xcx SNL', corners: 4 }],
  };
  const posts = [drop('c1', 'ann', catalog('loveless')), drop('c2', 'ben', catalog('loveless')), drop('c3', 'cat', catalog('loveless'))];
  const { trends } = computeTrends({ corners, posts, idx, now: NOW });
  const t = withSamples(trends, seed, idx);
  // The real artist keeps its real count (3), not the sample's 20; samples fill in by count.
  assert.deepEqual(t.artists.map(a => [a.name, a.corners]), [['Frank Ocean', 9], ['Frankie Valli', 8], ['My Bloody Valentine', 3]]);
  assert.equal(t.artists.find(a => a.name === 'Frank Ocean').cover, 'https://x/blonde.jpg');
  assert.equal(t.artists.find(a => a.name === 'Frankie Valli').cover, undefined);
  // Albums only when they're in the catalog.
  assert.deepEqual(t.albums.map(a => [a.id, a.corners]), [['blonde', 6], ['loveless', 3]]);
  assert.deepEqual(t.topics, [{ name: 'Ticketing reform', corners: 11 }, { name: 'Charli xcx SNL', corners: 4 }]);
  assert.deepEqual(t.sounds.map(x => x.name).sort(), ['Dreamy', 'Hazy', 'Noise Pop', 'Shoegaze']);
  // No seed: nothing changes.
  assert.equal(withSamples(trends, null, idx), trends);
});

test('hot takes: answered messages from public Corners only; samples never link', () => {
  const msg = (cornerId, uid, text, extra = {}) => ({ id: `p${n++}`, cornerId, uid, username: uid, text, kind: 'text', reactions: {}, createdAt: NOW - DAY, ...extra });
  const pub = msg('c3', 'ann', 'Slayyyter on SNL was a yawner. Where did the punk go?', { reactions: { '👎': ['ben'] } });
  const priv = msg('c1', 'ann', 'This is a private opinion nobody else should see', { reactions: { '👍': ['ben'] } });
  const short = msg('c3', 'cat', 'lol yes', { reactions: { '😂': ['ben'] } });
  const quiet = msg('c3', 'dan', 'Nobody answered this one at all, sadly');
  const reply = msg('c3', 'eve', 'A reply that only makes sense in its thread', { replyToId: pub.id, reactions: { '🔥': ['ann'] } });
  const { trends } = computeTrends({ corners, posts: [pub, priv, short, quiet, reply], idx, now: NOW });
  assert.deepEqual(trends.publicTakes.map(t => [t.postId, t.username, t.cornerName, t.score]), [[pub.id, 'ann', 'Open Mic', 2]]);
  assert.ok(!JSON.stringify(trends).includes('private opinion'));

  const seed = { hotTakes: [{ text: 'A made-up take', username: 'Marci05', cornerName: 'Open Mic' }] };
  const t = withSamples(trends, seed, idx);
  assert.equal(t.publicTakes[0].postId, pub.id);   // real ones first
  // Samples never link anywhere, even when the names match a real person or Corner.
  assert.deepEqual(t.publicTakes[1], { postId: 'sample-0', text: 'A made-up take', username: 'Marci05', cornerName: 'Open Mic', score: 0, createdAt: 0 });
});
