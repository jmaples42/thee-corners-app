// Run with: npm run test:mentions   (pure functions, no emulator)
const { test } = require('node:test');
const assert = require('node:assert');
const path = require('path');
const { execSync } = require('child_process');

const out = path.join(__dirname, '.build-mentions');
execSync(`npx tsc src/utils/mentions.ts --outDir ${out} --module commonjs --target es2020 --skipLibCheck`,
  { cwd: path.join(__dirname, '..'), stdio: 'pipe' });
const { activeMention, suggestPeople, insertMention, splitMentions, mentionedUids } = require(path.join(out, 'mentions.js'));

const people = [
  { uid: 'u1', handle: 'velvet_otter' },
  { uid: 'u2', handle: 'otto_77' },
  { uid: 'u3', handle: 'moss' },
];

test('a mention in progress is an @ at the end, at the start or after a space', () => {
  assert.deepEqual(activeMention('@'), { query: '', start: 0 });
  assert.deepEqual(activeMention('hey @ot'), { query: 'ot', start: 4 });
  assert.deepEqual(activeMention('hey @OT'), { query: 'ot', start: 4 });
  assert.equal(activeMention('mail me@ex'), null);
  assert.equal(activeMention('hey @ot there'), null);
  assert.equal(activeMention('no tag'), null);
});

test('suggestions: starts-with first, then contains', () => {
  assert.deepEqual(suggestPeople(people, 'ot').map(p => p.handle), ['otto_77', 'velvet_otter']);
  assert.deepEqual(suggestPeople(people, '').map(p => p.handle), ['velvet_otter', 'otto_77', 'moss']);
  assert.deepEqual(suggestPeople(people, 'zzz'), []);
});

test('inserting replaces the half-typed handle and leaves a space', () => {
  assert.equal(insertMention('hey @ot', 4, 'otto_77'), 'hey @otto_77 ');
  assert.equal(insertMention('@', 0, 'moss'), '@moss ');
});

test('splitting finds tags of known people only, on their own', () => {
  const segs = splitMentions('hi @Moss and @nobody, also a@moss.com and @velvet_otter!', people);
  assert.deepEqual(segs.filter(s => s.uid).map(s => [s.text, s.uid]), [['@Moss', 'u3'], ['@velvet_otter', 'u1']]);
  assert.equal(segs.map(s => s.text).join(''), 'hi @Moss and @nobody, also a@moss.com and @velvet_otter!');
  assert.deepEqual(splitMentions('plain', people), [{ text: 'plain' }]);
  assert.deepEqual(splitMentions('', people), []);
  // A longer handle is not mistaken for a shorter one that starts it.
  assert.deepEqual(splitMentions('@otto_777', people), [{ text: '@otto_777' }]);
});

test('only people still tagged in the final text are kept, once each', () => {
  assert.deepEqual(mentionedUids('@moss @moss and @otto_77', people), ['u3', 'u2']);
  assert.deepEqual(mentionedUids('I took the tag back out', people), []);
});
