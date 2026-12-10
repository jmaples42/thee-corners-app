// Run with: npm run test:bundle
const { test } = require('node:test');
const assert = require('node:assert');
const { buildBundle, MAX_BYTES } = require('../scripts/catalog/bundle');

const album = (n, extra = {}) => ({ id: `id${n}`, rank: n, title: `Album ${n}`, artist: `Artist ${n % 50}`, year: 1970 + (n % 50), cover: `https://example.com/${n}.jpg`, ...extra });
const many = n => Array.from({ length: n }, (_, i) => album(i + 1, { genres: ['Art Rock', 'Psychedelic Rock', 'Krautrock'], label: 'Some Records' }));

test('every album is in exactly one chunk, in rank order', () => {
  const { meta, chunks } = buildBundle(many(5000), 100 * 1024);
  const all = chunks.flatMap(c => JSON.parse(c));
  assert.strictEqual(all.length, 5000);
  assert.strictEqual(meta.count, 5000);
  assert.strictEqual(meta.chunks, chunks.length);
  assert.deepStrictEqual(all.map(a => a.rank), Array.from({ length: 5000 }, (_, i) => i + 1));
  assert.ok(chunks.length > 1);
});

test('no chunk is bigger than the limit', () => {
  const { chunks } = buildBundle(many(12000));
  for (const c of chunks) assert.ok(Buffer.byteLength(c) <= MAX_BYTES, `chunk of ${Buffer.byteLength(c)} bytes`);
  assert.ok(chunks.length >= 3 && chunks.length <= 12, `${chunks.length} chunks for 12,000 albums`);
});

test('hidden albums are left out, and empty fields are dropped', () => {
  const rows = [album(1), album(2, { hidden: true }), album(3, { label: null, genres: [], lists: [] })];
  const { chunks } = buildBundle(rows);
  const all = chunks.flatMap(c => JSON.parse(c));
  assert.deepStrictEqual(all.map(a => a.id), ['id1', 'id3']);
  assert.ok(!('label' in all[1]) && !('genres' in all[1]) && !('lists' in all[1]));
  assert.ok(!('hidden' in all[0]));
});

test('the version changes when the catalog does, and only then', () => {
  const a = buildBundle(many(100)).meta.version;
  assert.strictEqual(buildBundle(many(100)).meta.version, a);
  assert.notStrictEqual(buildBundle([...many(100), album(101)]).meta.version, a);
  assert.notStrictEqual(buildBundle(many(100).map(x => x.id === 'id5' ? { ...x, cover: 'https://example.com/new.jpg' } : x)).meta.version, a);
});

test('an empty catalog is one empty bundle, not a crash', () => {
  const { meta, chunks } = buildBundle([]);
  assert.strictEqual(meta.count, 0);
  assert.strictEqual(chunks.length, 0);
});
