/**
 * Turns raw analytics events (src/analytics/track.ts) into the numbers the dashboard shows.
 * Pure: give it events, get numbers. Each event is { name, props, installId, uid, t } where t is the
 * server's time in ms. People are counted once per step (by install before sign-in, by account after).
 */

const DAY = 86400000;

// The intro's screens on each path, in order (src/screens/OnboardingScreen.tsx).
const INTRO_STEPS = {
  invited: ['about', 'handle', 'profile', 'discover'],
  fresh: ['about', 'handle', 'profile', 'corners', 'discover'],
};
const STEP_LABELS = {
  about: 'What Corners is', handle: 'Pick a handle', profile: 'Profile + Taste Maker',
  corners: 'How Corners work', discover: 'How Discover works',
};

const median = (xs) => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};
const pct = (n, d) => (d ? n / d : null);
const dayKey = (t) => new Date(t).toISOString().slice(0, 10);

function computeMetrics(events, { now = Date.now(), days = 30 } = {}) {
  const since = days ? now - days * DAY : 0;
  const all = events.filter(e => e.t >= since && e.t <= now).sort((a, b) => a.t - b.t);
  const named = (n) => all.filter(e => e.name === n);
  const installsWith = (pred) => new Set(all.filter(pred).map(e => e.installId));
  const first = (list, key) => {
    const m = new Map();
    for (const e of list) if (!m.has(e[key])) m.set(e[key], e);
    return m;
  };

  // ── Sign-in (by install) ───────────────────────────────────────────────────────────────────
  const signInSteps = [
    ['auth_viewed', 'Saw the sign-in screen'],
    ['auth_code_sent', 'Code sent'],
    ['auth_verified', 'Signed in'],
  ].map(([name, label]) => ({ key: name, label, count: installsWith(e => e.name === name).size }));
  const reasons = (name) => {
    const m = {};
    for (const e of named(name)) { const r = e.props?.reason || 'unknown'; m[r] = (m[r] || 0) + 1; }
    return Object.entries(m).sort((a, b) => b[1] - a[1]).map(([reason, count]) => ({ reason, count }));
  };

  // ── The intro, per path (by install) ───────────────────────────────────────────────────────
  const intro = {};
  for (const path of Object.keys(INTRO_STEPS)) {
    const started = installsWith(e => e.name === 'intro_started' && e.props?.path === path);
    const stepTimes = new Map();   // install -> step -> first time seen
    for (const e of all) {
      if (e.name !== 'intro_step' || e.props?.path !== path || !started.has(e.installId)) continue;
      const m = stepTimes.get(e.installId) || new Map();
      if (!m.has(e.props.step)) m.set(e.props.step, e.t);
      stepTimes.set(e.installId, m);
    }
    const done = first(all.filter(e => e.name === 'intro_done' && e.props?.path === path && started.has(e.installId)), 'installId');
    const steps = INTRO_STEPS[path].map((step, i, list) => {
      const reached = [...stepTimes.values()].filter(m => m.has(step));
      // How long people spent on this screen: until the next screen (or finishing, on the last).
      const durations = [];
      for (const [install, m] of stepTimes) {
        if (!m.has(step)) continue;
        const end = i + 1 < list.length ? m.get(list[i + 1]) : done.get(install)?.t;
        if (end && end >= m.get(step)) durations.push((end - m.get(step)) / 1000);
      }
      return { key: step, label: STEP_LABELS[step], count: reached.length, medianSeconds: median(durations) };
    });
    steps.push({ key: 'done', label: 'Finished the intro', count: done.size, medianSeconds: null });
    const actions = {};
    for (const e of done.values()) actions[e.props?.action || 'unknown'] = (actions[e.props?.action || 'unknown'] || 0) + 1;
    const skips = {};
    for (const e of all) if (e.name === 'intro_skipped' && e.props?.path === path) skips[e.props?.from || '?'] = (skips[e.props?.from || '?'] || 0) + 1;
    if (path === 'invited') {
      steps.push({ key: 'joined', label: 'Joined the corner', count: installsWith(e => e.name === 'invite_joined' && started.has(e.installId)).size, medianSeconds: null });
    }
    intro[path] = { started: started.size, steps, actions, skips };
  }
  const replays = installsWith(e => e.name === 'intro_started' && e.props?.path === 'replay').size;

  // ── New accounts and their first week (by account) ─────────────────────────────────────────
  const signups = first(named('handle_chosen').filter(e => e.uid), 'uid');
  const byUid = new Map();
  for (const e of all) if (e.uid) (byUid.get(e.uid) || byUid.set(e.uid, []).get(e.uid)).push(e);
  const firstWeekChecks = [
    ['came_back', 'Came back another day', (e, s) => e.name === 'app_open' && e.t - s >= 20 * 3600000],
    ['post', 'Shared something in a corner', (e) => e.name === 'post_created'],
    ['reply', 'Replied to someone', (e) => e.name === 'post_created' && e.props?.kind === 'reply'],
    ['joined', 'Joined a corner', (e) => e.name === 'corner_joined' || e.name === 'invite_joined'],
    ['created', 'Started a corner', (e) => e.name === 'corner_created'],
    ['taste1', 'Played Taste Maker', (e) => e.name === 'taste_picks'],
    ['persona', 'Got a Taste Maker persona', (e) => e.name === 'persona_reached'],
  ];
  const cohort = [...signups.values()];
  const fullWeek = cohort.filter(s => now - s.t >= 7 * DAY).length;
  const firstWeek = firstWeekChecks.map(([key, label, test]) => {
    const count = cohort.filter(s => (byUid.get(s.uid) || []).some(e => e.t >= s.t && e.t - s.t <= 7 * DAY && test(e, s.t))).length;
    return { key, label, count, share: pct(count, cohort.length) };
  });
  const activeFirstWeek = cohort.filter(s => (byUid.get(s.uid) || []).some(e => e.t >= s.t && e.t - s.t <= 7 * DAY
    && ['post_created', 'taste_picks', 'corner_created', 'corner_joined', 'invite_joined'].includes(e.name))).length;

  // ── Daily ──────────────────────────────────────────────────────────────────────────────────
  const firstDay = days ? now - (days - 1) * DAY : (all[0]?.t ?? now);
  const daily = [];
  for (let t = firstDay; dayKey(t) <= dayKey(now); t += DAY) {
    const d = dayKey(t);
    daily.push({
      day: d,
      accounts: cohort.filter(s => dayKey(s.t) === d).length,
      signInViews: new Set(all.filter(e => e.name === 'auth_viewed' && dayKey(e.t) === d).map(e => e.installId)).size,
    });
    if (daily.length > 400) break;
  }

  const finishedNew = intro.invited.steps.find(s => s.key === 'done').count + intro.fresh.steps.find(s => s.key === 'done').count;
  const startedNew = intro.invited.started + intro.fresh.started;
  return {
    range: { days, since, now },
    events: all.length,
    tiles: {
      signInViews: signInSteps[0].count,
      newAccounts: cohort.length,
      introFinished: { count: finishedNew, of: startedNew, share: pct(finishedNew, startedNew) },
      invitesJoined: { count: intro.invited.steps.find(s => s.key === 'joined').count, of: intro.invited.started },
      activeFirstWeek: { count: activeFirstWeek, of: cohort.length, share: pct(activeFirstWeek, cohort.length) },
    },
    signIn: { steps: signInSteps, codeFailures: reasons('auth_code_failed'), verifyFailures: reasons('auth_verify_failed') },
    intro,
    replays,
    firstWeek: { cohort: cohort.length, fullWeek, checks: firstWeek },
    daily,
  };
}

module.exports = { computeMetrics, INTRO_STEPS, STEP_LABELS };
