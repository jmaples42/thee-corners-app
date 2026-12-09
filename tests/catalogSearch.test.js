// Run with: npm run test:search   (pure functions, no emulator)
const { test } = require('node:test');
const assert = require('node:assert');
const path = require('path');
const { execSync } = require('child_process');

const out = path.join(__dirname, '.build-search');
try {
  execSync(`npx tsc src/utils/catalogSearch.ts --outDir ${out} --module commonjs --target es2020 --skipLibCheck`,
    { cwd: path.join(__dirname, '..'), stdio: 'pipe' });
} catch (e) { /* tsc emits even when it reports the app's known firebase typing error */ }
const { searchCatalog, fold, albumKey } = require(path.join(out, 'utils/catalogSearch.js'));

const cat = [
  { id: '1', rank: 1, title: "What's Going On", artist: 'Marvin Gaye', year: 1971 },
  { id: '2', rank: 4, title: 'Abbey Road', artist: 'The Beatles', year: 1969 },
  { id: '3', rank: 101, title: 'Led Zeppelin', artist: 'Led Zeppelin', year: 1969 },
  { id: '4', rank: 20, title: 'Led Zeppelin IV', artist: 'Led Zeppelin', year: 1971 },
  { id: '5', rank: 454, title: 'Ege Bamyası', artist: 'Can', year: 1972 },
  { id: '6', rank: 60, title: 'Revolver', artist: 'The Beatles', year: 1966 },
];

test('fold ignores case, accents and punctuation', () => {
  assert.equal(fold("What's  Going On?"), 'whats going on');
  assert.equal(fold('What’s Going On'), 'whats going on');
  assert.equal(fold('Ege Bamyası'), 'ege bamyasi');
  assert.equal(fold('Björk — Debut'), 'bjork debut');
});

test('every typed word must match title or artist', () => {
  assert.deepEqual(searchCatalog(cat, 'beatles').map(a => a.id), ['2', '6']);
  assert.deepEqual(searchCatalog(cat, 'abbey beatles').map(a => a.id), ['2']);
  assert.deepEqual(searchCatalog(cat, 'nothing like this'), []);
  assert.deepEqual(searchCatalog(cat, '   '), []);
});

test('the exact title beats a longer one, then rank decides', () => {
  assert.deepEqual(searchCatalog(cat, 'led zeppelin').map(a => a.id), ['3', '4']);
  assert.equal(searchCatalog(cat, 'whats going on')[0].id, '1');
  assert.equal(searchCatalog(cat, "what's going")[0].id, '1');
});

test('accents do not get in the way of finding a record', () => {
  assert.equal(searchCatalog(cat, 'ege bamyasi')[0].id, '5');
});

test('albumKey treats remasters and a leading "The" as the same album', () => {
  assert.equal(albumKey('Abbey Road (Remastered 2009)', 'The Beatles'), albumKey('Abbey Road', 'Beatles'));
  assert.notEqual(albumKey('Revolver', 'The Beatles'), albumKey('Abbey Road', 'The Beatles'));
});
