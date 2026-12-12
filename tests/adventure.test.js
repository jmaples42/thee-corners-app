// Run with: npm run test:adventure   (pure functions, no emulator)
const { test } = require('node:test');
const assert = require('node:assert');
const path = require('path');
const { execSync } = require('child_process');

const root = path.join(__dirname, '..');
const out = path.join(__dirname, '.build-adventure');
execSync(`npx tsc src/utils/adventure.ts src/utils/tasteGame.ts --outDir ${out} --module commonjs --target es2020 --skipLibCheck`, { cwd: root, stdio: 'pipe' });
const { normalizeArtist, artistRanker, makeAdventure } = require(path.join(out, 'adventure.js'));
const { adventureOf } = require(path.join(out, 'tasteGame.js'));

const LIST = [['Taylor Swift', 3], ['Coldplay', 37], ['U2', 276], ['Beyoncé', 12], ['The Weeknd', 4]];

test('artist names are matched without accents, case, "The", or punctuation', () => {
  assert.equal(normalizeArtist('Beyoncé'), 'beyonce');
  assert.equal(normalizeArtist('The Weeknd'), 'weeknd');
  assert.equal(normalizeArtist('AC/DC'), 'ac dc');
  const rank = artistRanker(LIST);
  assert.equal(rank('beyonce'), 12);
  assert.equal(rank('Weeknd'), 4);
  assert.equal(rank('Minutemen'), null);
});

test('a credit with several artists counts as the biggest one', () => {
  const rank = artistRanker(LIST);
  assert.equal(rank('Taylor Swift & Coldplay'), 3);
  assert.equal(rank('Unknown feat. U2'), 276);
  assert.equal(rank('Nobody x Nobody Else'), null);
});

const album = (id, artist, genres) => ({ id, artist, title: id.toUpperCase(), year: 2000, genres });
const catalog = [
  album('swift', 'Taylor Swift', ['Pop Rock']), album('cold', 'Coldplay', ['Pop Rock']), album('u2', 'U2', ['Pop Rock']),
  ...Array.from({ length: 30 }, (_, i) => album(`pop${i}`, `Other ${i}`, ['Pop Rock'])),
  album('minute', 'Minutemen', ['Hardcore Punk']), album('dicks', 'Dicks', ['Powerviolence']),
];

test('big artists score low, unknown ones high, and a rare genre pushes a deep cut deeper', () => {
  const score = makeAdventure(catalog, LIST);
  const s = id => score(catalog.find(a => a.id === id));
  assert.ok(s('swift') < s('cold') && s('cold') < s('u2'), 'rank 3 < 37 < 276');
  assert.ok(s('u2') < s('pop0'), 'any listed artist is more mainstream than an unlisted one with the same genre');
  assert.ok(s('minute') > s('pop0'), 'same unlisted artist status, but a rarer genre is deeper');
  for (const a of catalog) assert.ok(s(a.id) >= 0 && s(a.id) <= 1, a.id);
});

test('picking the big names puts you at the crowd-pleaser end, picking the deep cuts at the other', () => {
  const score = makeAdventure(catalog, LIST);
  const safe = { swift: [1100, 20, 0], cold: [1090, 18, 1], u2: [1080, 15, 1], minute: [900, 0, 18], dicks: [880, 0, 20] };
  const bold = { swift: [880, 0, 20], cold: [900, 1, 18], u2: [900, 1, 15], minute: [1090, 18, 0], dicks: [1100, 20, 0] };
  const a = adventureOf(catalog, safe, score), b = adventureOf(catalog, bold, score);
  assert.ok(a.position < 0.2, `crowd-pleaser end, got ${a.position}`);
  assert.equal(a.label, 'Crowd-pleaser');
  assert.ok(b.position > 0.8, `deep end, got ${b.position}`);
  assert.equal(b.label, 'Deep diver');
  assert.equal(a.mostMainstream.id, 'swift');
  assert.equal(a.deepest.id, 'u2');   // the deepest of the albums you actually picked
  assert.equal(b.deepest.id, 'dicks');
});

test('a few picks stay near the middle; no wins or no losses gives nothing', () => {
  const score = makeAdventure(catalog, LIST);
  const few = adventureOf(catalog, { swift: [1016, 1, 0], dicks: [984, 0, 1] }, score);
  assert.ok(few.position > 0.3 && few.position < 0.5, `few picks, got ${few.position}`);
  assert.equal(adventureOf(catalog, { swift: [1016, 3, 0] }, score), null);
  assert.equal(adventureOf(catalog, {}, score), null);
  assert.equal(adventureOf(catalog, { gone: [1016, 3, 2] }, score), null);   // albums that left the catalog
});

test('an even mix lands in the middle and is called a bit of both', () => {
  const score = makeAdventure(catalog, LIST);
  const mixed = { swift: [1000, 10, 10], dicks: [1000, 10, 10], cold: [1000, 10, 10], minute: [1000, 10, 10] };
  const r = adventureOf(catalog, mixed, score);
  assert.ok(Math.abs(r.position - 0.5) < 0.01);
  assert.equal(r.label, 'A bit of both');
});
