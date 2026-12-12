#!/usr/bin/env node
/**
 * Turns the top-artists list (scripts/catalog/top-artists.csv: the 1,000 biggest artists, ranked) into
 * src/data/topArtists.json, which the app bundles. The "Your Taste" page uses it to tell a mainstream
 * pick (Coldplay, rank 37) from a deep cut (an artist that isn't on the list at all).
 *
 *   node scripts/catalog/artist-ranks.js            # writes src/data/topArtists.json: [[name, rank], ...]
 *
 * The list changes the app only when this is rerun and the result is shipped with an update.
 */
const fs = require('fs');
const path = require('path');

const FILE = path.join(__dirname, 'top-artists.csv');
const OUT = path.join(__dirname, '..', '..', 'src', 'data', 'topArtists.json');

// A minimal CSV reader: quoted fields may hold commas.
function parseLine(line) {
  const out = [];
  let cur = '', q = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (q) { if (c === '"' && line[i + 1] === '"') { cur += '"'; i++; } else if (c === '"') q = false; else cur += c; }
    else if (c === '"') q = true;
    else if (c === ',') { out.push(cur); cur = ''; }
    else cur += c;
  }
  out.push(cur);
  return out;
}

const rows = fs.readFileSync(FILE, 'utf8').split(/\r?\n/).filter(Boolean);
const head = parseLine(rows[0]).map(h => h.trim().toLowerCase());
const iRank = head.indexOf('rank'), iArtist = head.indexOf('artist');
if (iRank < 0 || iArtist < 0) { console.error('Expected Rank and Artist columns.'); process.exit(1); }
const list = rows.slice(1).map(parseLine)
  .map(r => [r[iArtist].trim(), Number(r[iRank])])
  .filter(([name, rank]) => name && Number.isFinite(rank) && rank > 0)
  .sort((a, b) => a[1] - b[1]);
fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT, JSON.stringify(list));
console.log(`Wrote ${list.length} artists to ${path.relative(process.cwd(), OUT)} (rank ${list[0][1]} to ${list[list.length - 1][1]}).`);
