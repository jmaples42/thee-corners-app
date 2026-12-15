// Run with: npm run test:analytics
const { test } = require('node:test');
const assert = require('node:assert');
const { computeMetrics } = require('../scripts/analytics/metrics');

const DAY = 86400000;
const NOW = Date.UTC(2026, 11, 15, 18);
const T0 = NOW - 10 * DAY;
let n = 0;
const ev = (name, installId, uid, secs, props = {}) => ({ name, installId, uid, t: T0 + secs * 1000, props, id: n++ });

// Three phones: one invited (finishes and joins), one fresh (leaves at the handle), one returning (signs in only).
const intro = (install, uid, path, steps, start) => steps.map((step, i) => ev('intro_step', install, i > 1 ? uid : null, start + i * 10, { step, index: i, path }));
const events = [
  ev('auth_viewed', 'i1', null, 0), ev('auth_code_sent', 'i1', null, 30), ev('auth_verified', 'i1', null, 60),
  ev('intro_started', 'i1', null, 61, { path: 'invited' }),
  ...intro('i1', 'u1', 'invited', ['about', 'handle', 'profile', 'discover'], 61),
  ev('handle_chosen', 'i1', 'u1', 80, { typed: false }),
  ev('intro_done', 'i1', 'u1', 111, { path: 'invited', action: 'join' }),
  ev('invite_joined', 'i1', 'u1', 112), ev('app_open', 'i1', 'u1', 113),
  ev('post_created', 'i1', 'u1', 2 * 86400, { kind: 'reply' }),
  ev('app_open', 'i1', 'u1', 2 * 86400),

  ev('auth_viewed', 'i2', null, 100), ev('auth_code_sent', 'i2', null, 130), ev('auth_verified', 'i2', null, 160),
  ev('intro_started', 'i2', null, 161, { path: 'fresh' }),
  ...intro('i2', 'u2', 'fresh', ['about', 'handle'], 161),

  ev('auth_viewed', 'i3', null, 200), ev('auth_code_failed', 'i3', null, 210, { reason: 'auth/too-many-requests' }),
  ev('auth_viewed', 'i3', null, 300), ev('auth_code_sent', 'i3', null, 310), ev('auth_verified', 'i3', null, 330),

  ev('intro_started', 'i9', 'u9', 400, { path: 'replay' }),
  ev('auth_viewed', 'old', null, -30 * 86400),   // before the range
];

const m = computeMetrics(events, { now: NOW, days: 30 });

test('sign-in counts each phone once per step, and lists failures', () => {
  assert.deepStrictEqual(m.signIn.steps.map(s => s.count), [3, 3, 3]);
  assert.deepStrictEqual(m.signIn.codeFailures, [{ reason: 'auth/too-many-requests', count: 1 }]);
});

test('the intro funnel is per path, with time on each screen', () => {
  const inv = m.intro.invited.steps;
  assert.deepStrictEqual(inv.map(s => [s.key, s.count]), [['about', 1], ['handle', 1], ['profile', 1], ['discover', 1], ['done', 1], ['joined', 1]]);
  assert.strictEqual(inv[0].medianSeconds, 10);
  assert.strictEqual(inv[3].medianSeconds, 20);   // discover at 91s, finished at 111s
  const fresh = m.intro.fresh.steps;
  assert.deepStrictEqual(fresh.map(s => s.count), [1, 1, 0, 0, 0, 0]);
  assert.deepStrictEqual(m.intro.invited.actions, { join: 1 });
  assert.strictEqual(m.replays, 1);
});

test('tiles and the first week', () => {
  assert.strictEqual(m.tiles.signInViews, 3);                     // the old one is outside 30 days
  assert.strictEqual(m.tiles.newAccounts, 1);
  assert.deepStrictEqual([m.tiles.introFinished.count, m.tiles.introFinished.of], [1, 2]);
  const by = Object.fromEntries(m.firstWeek.checks.map(c => [c.key, c.count]));
  assert.deepStrictEqual(by, { came_back: 1, post: 1, reply: 1, joined: 1, created: 0, taste1: 0, persona: 0 });
  assert.strictEqual(m.tiles.activeFirstWeek.count, 1);
  assert.strictEqual(m.daily.length, 30);
  assert.strictEqual(m.daily.reduce((s, d) => s + d.accounts, 0), 1);
});

test('an empty range gives zeros, not errors', () => {
  const e = computeMetrics([], { now: NOW, days: 7 });
  assert.strictEqual(e.tiles.newAccounts, 0);
  assert.strictEqual(e.tiles.introFinished.share, null);
  assert.strictEqual(e.daily.length, 7);
});
