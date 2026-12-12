// Shared by build.js, publish.js and editor.js.
const fs = require('fs');
const path = require('path');

const DIR = __dirname;
const FILES = {
  auto: path.join(DIR, 'albums.auto.json'),     // what the build found, before any hand fix
  additions: path.join(DIR, 'additions.json'),  // albums added by hand in the editor (never overwritten)
  albums: path.join(DIR, 'albums.json'),        // auto + overrides: what gets published
  overrides: path.join(DIR, 'overrides.json'),  // hand fixes, keyed by album id
  genres: path.join(DIR, 'genres.json'),        // genres filled in by genres.js ({ id: [genre, ...] }), for albums that came without
  labels: path.join(DIR, 'labels.json'),        // record labels looked up by labels.js ({ id: label|null })
  missing: path.join(DIR, 'missing-covers.txt'),
  dismissed: path.join(DIR, 'suggestions-dismissed.json'),  // suggestion keys you chose to ignore
  reportsDismissed: path.join(DIR, 'reports-dismissed.json'),  // reports you looked at and left alone
  state: path.join(DIR, '.editor-state.json'),  // gitignored: edits not yet published
};

const readJson = (file, fallback) => (fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : fallback);
const writeJson = (file, data) => fs.writeFileSync(file, JSON.stringify(data, null, 2) + '\n');

// The fields a person may fix by hand.
const EDITABLE = ['title', 'artist', 'year', 'cover', 'label', 'hidden'];

// Every album before overrides: the Rolling Stone 500 the build found, then the ones added by hand.
const baseRows = () => [...readJson(FILES.auto, []), ...readJson(FILES.additions, [])];

// Tags too broad to mean anything. They are dropped from every album, whatever brought them in
// (a bulk import, genres.js, an override), so a re-import can't bring them back. The Rock family
// in the app still finds albums by their specific tags (Hard Rock, Post-Rock, ...).
const BANNED_GENRES = new Set(['Rock']);
const withoutBanned = genres => (genres || []).filter(g => !BANNED_GENRES.has(g));

// auto rows + overrides -> the catalog. Hidden albums stay in the file (so the editor can show and
// restore them) but are marked, and publish leaves them out.
function mergeOverrides(auto, overrides) {
  const labels = readJson(FILES.labels, {});
  const genres = readJson(FILES.genres, {});
  return auto.map(row => {
    const o = overrides[row.id];
    const withLabel = labels[row.id] ? { ...row, label: labels[row.id] } : { ...row };
    // Genres from genres.js fill in only where the album has none of its own (a bulk import brings its own).
    if (!(withLabel.genres && withLabel.genres.length) && genres[row.id] && genres[row.id].length) withLabel.genres = genres[row.id];
    const out = o ? { ...withLabel, ...o } : withLabel;
    if (o) {
      if (o.cover) out.coverSource = 'manual';
      if (!o.hidden) delete out.hidden;
    }
    if (out.genres) out.genres = withoutBanned(out.genres);
    return out;
  });
}

function missingReport(rows) {
  const missing = rows.filter(r => !r.hidden && !r.cover);
  return `# Albums with no cover yet (${missing.length}). Fix them in the editor (npm run catalog:edit)\n`
    + `# or with an entry in overrides.json:  "<id>": { "cover": "https://…/image.jpg" }\n\n`
    + missing.map(r => `${String(r.rank).padStart(3)}  ${r.id}  ${r.artist} — ${r.title} (${r.year})`).join('\n') + '\n';
}

module.exports = { DIR, FILES, readJson, writeJson, EDITABLE, baseRows, mergeOverrides, missingReport, BANNED_GENRES };
