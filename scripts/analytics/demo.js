/**
 * Made-up events for trying the dashboard without real data (npm run analytics -- --demo).
 * The page says DEMO DATA in a banner whenever these are showing. Seeded, so it's the same each run.
 */
const DAY = 86400000;

function demoEvents(now = Date.now()) {
  let seed = 7;
  const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const events = [];
  const push = (name, installId, uid, t, props = {}) => events.push({ name, installId, uid, t, props });

  for (let i = 0; i < 420; i++) {
    const install = `demo${i}`;
    let t = now - Math.floor(rand() * 30 * DAY);
    push('auth_viewed', install, null, t);
    if (rand() < 0.18) continue;
    t += 20000 + rand() * 40000; push('auth_code_sent', install, null, t);
    if (rand() < 0.1) { push('auth_verify_failed', install, null, t + 30000, { reason: 'auth/invalid-verification-code' }); if (rand() < 0.5) continue; }
    t += 25000 + rand() * 60000; push('auth_verified', install, null, t);
    if (rand() < 0.25) continue;   // a returning person on a new phone: no intro
    const uid = `u${i}`;
    const invited = rand() < 0.45;
    const path = invited ? 'invited' : 'fresh';
    const steps = invited ? ['about', 'handle', 'profile', 'discover'] : ['about', 'handle', 'profile', 'corners', 'discover'];
    push('intro_started', install, null, t, { path, count: steps.length });
    let quit = false;
    let signedUp = 0;
    for (let s = 0; s < steps.length; s++) {
      push('intro_step', install, s > 1 ? uid : null, t, { step: steps[s], index: s, path });
      const leaveOdds = steps[s] === 'handle' ? 0.08 : steps[s] === 'corners' ? 0.06 : 0.03;
      if (rand() < leaveOdds) { quit = true; break; }
      t += (steps[s] === 'handle' ? 15000 : 6000) + rand() * 20000;
      if (steps[s] === 'handle') { signedUp = t; push('handle_chosen', install, uid, t, { typed: rand() < 0.3 }); }
      if (s >= 2 && s < steps.length - 1 && rand() < 0.12) { push('intro_skipped', install, uid, t, { from: steps[s], path }); s = steps.length - 2; }
    }
    if (quit) continue;
    const action = invited ? (rand() < 0.85 ? 'join' : 'not_now') : 'go';
    push('intro_done', install, uid, t, { path, action });
    if (action === 'join') { push('invite_joined', install, uid, t + 800); push('corner_joined', install, uid, t + 800, { via: 'intro' }); }
    push('app_open', install, uid, t + 1000);
    // The first week.
    if (rand() < 0.55) push('app_open', install, uid, signedUp + DAY * (1 + Math.floor(rand() * 5)));
    if (rand() < (invited ? 0.5 : 0.25)) push('post_created', install, uid, signedUp + rand() * 3 * DAY, { kind: rand() < 0.4 ? 'reply' : 'link' });
    if (rand() < 0.4) push('taste_picks', install, uid, signedUp + rand() * 2 * DAY, { count: 1 });
    if (rand() < 0.15) push('persona_reached', install, uid, signedUp + rand() * 4 * DAY, { persona: 'porch-poet' });
    if (!invited && rand() < 0.2) push('corner_created', install, uid, signedUp + rand() * 2 * DAY, { public: false, count: 2 });
  }
  for (let i = 0; i < 12; i++) push('intro_started', `demo${i}`, `u${i}`, now - rand() * 20 * DAY, { path: 'replay', count: 4 });
  return events.filter(e => e.t <= now);
}

module.exports = { demoEvents };
