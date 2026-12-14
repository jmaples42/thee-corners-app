// Run with: npm run test:thread   (pure functions, no emulator)
const { test } = require('node:test');
const assert = require('node:assert');
const path = require('path');
const { execSync } = require('child_process');

const out = path.join(__dirname, '.build-taste');
execSync(`npx tsc src/utils/thread.ts --outDir ${out} --module commonjs --target es2020 --skipLibCheck`,
  { cwd: path.join(__dirname, '..'), stdio: 'pipe' });
const { threadRows } = require(path.join(out, 'thread.js'));

const m = (id, t, replyToId) => ({ id, createdAt: t, ...(replyToId ? { replyToId } : {}) });
// The list arrives newest first. On screen (the list is inverted) it reads bottom to top.
const onScreen = rows => rows.map(r => r.message.id).reverse();

test('with no replies nothing moves', () => {
  const rows = threadRows([m('c', 3), m('b', 2), m('a', 1)]);
  assert.deepEqual(onScreen(rows), ['a', 'b', 'c']);
  assert.ok(rows.every(r => !r.reply));
});

test('a 5pm reply to the 3pm drop sits directly under the 3pm drop', () => {
  // 3pm drop, 4pm another drop, 5pm reply to the 3pm drop
  const rows = threadRows([m('reply', 17, 'drop3'), m('drop4', 16), m('drop3', 15)]);
  assert.deepEqual(onScreen(rows), ['drop3', 'reply', 'drop4']);
  assert.deepEqual(rows.map(r => r.reply).reverse(), [false, true, false]);
});

test('replies run down from the original, oldest first', () => {
  const rows = threadRows([m('r2', 9, 'o'), m('x', 8), m('r1', 7, 'o'), m('o', 1)]);
  assert.deepEqual(onScreen(rows), ['o', 'r1', 'r2', 'x']);
});

test('a reply to a reply stays in the same thread', () => {
  const rows = threadRows([m('r2', 9, 'r1'), m('r1', 7, 'o'), m('o', 1)]);
  assert.deepEqual(onScreen(rows), ['o', 'r1', 'r2']);
  assert.ok(rows.every(r => r.rootId === 'o'));
});

test('a reply whose original is gone or hidden stands on its own', () => {
  const rows = threadRows([m('r', 9, 'deleted'), m('a', 1)]);
  assert.deepEqual(onScreen(rows), ['a', 'r']);
  assert.ok(rows.every(r => !r.reply));
});

test('a reply that points at itself, or two that point at each other, cannot loop forever', () => {
  assert.equal(threadRows([m('a', 1, 'a')]).length, 1);
  const rows = threadRows([m('b', 2, 'a'), m('a', 1, 'b')]);
  assert.equal(rows.length, 2);
});
