#!/usr/bin/env node
/**
 * The onboarding dashboard: a page on your own Mac showing how sign-in and the first-run intro are
 * doing, from the events the app writes (src/analytics/track.ts).
 *
 *   npm run analytics              then open http://localhost:4748
 *   npm run analytics -- --demo    made-up data, to try the page (it says DEMO DATA)
 *
 * It listens on 127.0.0.1 only and reads Firestore's events/ with service-account.json, so it is a
 * tool for you, not something to deploy. The numbers are worked out in metrics.js.
 */
const http = require('http');
const fs = require('fs');
const path = require('path');
const { computeMetrics } = require('./metrics');
const { demoEvents } = require('./demo');

const PORT = Number(process.env.PORT) || 4748;
const DEMO = process.argv.includes('--demo');
const DAY = 86400000;

let db;
function firestore() {
  if (!db) {
    const admin = require('firebase-admin');
    const key = path.join(__dirname, '../../service-account.json');
    if (!fs.existsSync(key)) throw new Error('service-account.json is missing from the repo root.');
    admin.initializeApp({ credential: admin.credential.cert(JSON.parse(fs.readFileSync(key, 'utf8'))) });
    db = admin.firestore();
  }
  return db;
}

// Events since a time, as { name, props, installId, uid, t }. Cached for a minute so flipping between
// ranges doesn't re-read everything.
let cache = { at: 0, since: Infinity, events: [] };
async function loadEvents(since) {
  if (DEMO) return demoEvents();
  if (Date.now() - cache.at < 60000 && cache.since <= since) return cache.events;
  const { Timestamp } = require('firebase-admin/firestore');
  const snap = await firestore().collection('events').where('serverAt', '>=', Timestamp.fromMillis(since)).get();
  const events = snap.docs.map(d => {
    const e = d.data();
    return { name: e.name, props: e.props || {}, installId: e.installId, uid: e.uid || null, t: e.serverAt?.toMillis?.() ?? e.at };
  });
  cache = { at: Date.now(), since, events };
  return events;
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://localhost:${PORT}`);
  try {
    if (url.pathname === '/') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(fs.readFileSync(path.join(__dirname, 'dashboard.html'), 'utf8'));
      return;
    }
    if (url.pathname === '/api/metrics') {
      const days = Math.max(0, Math.min(3650, Number(url.searchParams.get('days') ?? 30) || 0));
      if (url.searchParams.get('fresh')) cache.at = 0;
      const now = Date.now();
      // A week before the range too, so "came back" and first-week numbers have what they need.
      const events = await loadEvents(days ? now - (days + 7) * DAY : 0);
      const body = { demo: DEMO, ...computeMetrics(events, { now, days }) };
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(body));
      return;
    }
    res.writeHead(404); res.end('Not found');
  } catch (e) {
    res.writeHead(500, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: String(e.message || e) }));
  }
});

server.listen(PORT, '127.0.0.1', () => console.log(`Onboarding dashboard${DEMO ? ' (DEMO DATA)' : ''}: http://localhost:${PORT}`));
