// Run with: npm run test:time   (pure function, no emulator)
const { test } = require('node:test');
const assert = require('node:assert');
const path = require('path');
const { execSync } = require('child_process');

const out = path.join(__dirname, '.build-time');
execSync(`npx tsc src/utils/time.ts --outDir ${out} --module commonjs --target es2020 --skipLibCheck`,
  { cwd: path.join(__dirname, '..'), stdio: 'pipe' });
const { messageTime } = require(path.join(out, 'time.js'));

// Local-time dates, so the tests hold in any time zone.
const at = (y, mo, d, h, mi) => new Date(y, mo - 1, d, h, mi).getTime();
const NOW = at(2026, 12, 11, 15, 30);

test('today shows just the time', () => {
  assert.equal(messageTime(at(2026, 12, 11, 14, 18), NOW), '2:18 PM');
  assert.equal(messageTime(at(2026, 12, 11, 9, 5), NOW), '9:05 AM');
});

test('midnight and noon read as 12, not 0', () => {
  assert.equal(messageTime(at(2026, 12, 11, 0, 7), NOW), '12:07 AM');
  assert.equal(messageTime(at(2026, 12, 11, 12, 0), NOW), '12:00 PM');
});

test('yesterday is by calendar day, not by 24 hours', () => {
  assert.equal(messageTime(at(2026, 12, 10, 23, 59), NOW), 'Yesterday 11:59 PM');
  assert.equal(messageTime(at(2026, 12, 10, 0, 1), at(2026, 12, 11, 0, 5)), 'Yesterday 12:01 AM');
});

test('earlier this year has the date; earlier years add the year', () => {
  assert.equal(messageTime(at(2026, 12, 9, 14, 18), NOW), 'Dec 9, 2:18 PM');
  assert.equal(messageTime(at(2026, 1, 2, 8, 30), NOW), 'Jan 2, 8:30 AM');
  assert.equal(messageTime(at(2025, 12, 31, 20, 0), NOW), 'Dec 31, 2025, 8:00 PM');
});

test('a time slightly in the future (a fast clock) still reads as today', () => {
  assert.equal(messageTime(at(2026, 12, 11, 15, 31), NOW), '3:31 PM');
});
