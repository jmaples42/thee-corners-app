// Run with: npm run test:linkdrop   (pure functions, no emulator)
const { test } = require('node:test');
const assert = require('node:assert');
const path = require('path');
const { execSync } = require('child_process');

const out = path.join(__dirname, '.build-linkdrop');
execSync(`npx tsc src/utils/linkDrop.ts --outDir ${out} --module commonjs --target es2020 --skipLibCheck`,
  { cwd: path.join(__dirname, '..'), stdio: 'pipe' });
const { findMusicLink, detectSource } = require(path.join(out, 'utils', 'linkDrop.js'));

test('a music link in a message is found, and the rest becomes the note', () => {
  const r = findMusicLink('Let me try this again https://youtu.be/LIO5VaoeMKg?is=278kCyP8CbahiT38');
  assert.equal(r.url, 'https://youtu.be/LIO5VaoeMKg?is=278kCyP8CbahiT38');
  assert.equal(r.source, 'youtube');
  assert.equal(r.rest, 'Let me try this again');
  assert.equal(findMusicLink('https://open.spotify.com/album/1A2B3C').rest, '');
  const apple = findMusicLink('so good (https://music.apple.com/us/album/x/123).');
  assert.equal(apple.url, 'https://music.apple.com/us/album/x/123');
  assert.equal(apple.rest, 'so good ().');
  assert.equal(findMusicLink('new one https://someband.bandcamp.com/album/thing!').source, 'bandcamp');
  assert.equal(findMusicLink('https://soundcloud.com/a/b and more').rest, 'and more');
});

test('other links, YouTube pages that are not videos, and plain text stay messages', () => {
  assert.equal(findMusicLink('tickets https://www.ticketmaster.com/event/1'), null);
  assert.equal(findMusicLink('https://www.youtube.com/@somechannel'), null);
  assert.equal(findMusicLink('no links here'), null);
  // The first music link wins, after an ordinary one.
  assert.equal(findMusicLink('read https://news.test/a then https://youtu.be/LIO5VaoeMKg').source, 'youtube');
  assert.equal(detectSource('https://itunes.apple.com/x'), 'apple');
});
