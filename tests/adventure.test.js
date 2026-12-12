// Run with: npm run test:adventure   (pure functions, no emulator)
const { test } = require('node:test');
const assert = require('node:assert');
const path = require('path');
const { execSync } = require('child_process');

const root = path.join(__dirname, '..');
const out = path.join(__dirname, '.build-adventure');
execSync(`npx tsc src/utils/adventure.ts src/utils/tasteGame.ts src/utils/recommend.ts src/utils/persona.ts --outDir ${out} --module commonjs --target es2020 --skipLibCheck`, { cwd: root, stdio: 'pipe' });
const { normalizeArtist, artistRanker, makeAdventure } = require(path.join(out, 'adventure.js'));
const { adventureOf, NO_HIDDEN, GENRE_FAMILIES } = require(path.join(out, 'tasteGame.js'));
const { personaFor, ALL_PERSONAS, GENRE_PERSONAS, MIN_PICKS_FOR_PERSONA } = require(path.join(out, 'persona.js'));
const { suggest, enoughForSuggestions, MIN_PICKS_FOR_SUGGESTIONS } = require(path.join(out, 'recommend.js'));

const LIST = [['Taylor Swift', 3], ['Coldplay', 37], ['U2', 276], ['Beyoncé', 12], ['The Weeknd', 4]];

test('artist names are matched without accents, case, "The", or punctuation', () => {
  assert.equal(normalizeArtist('Beyoncé'), 'beyonce');
  assert.equal(normalizeArtist('The Weeknd'), 'weeknd');
  assert.equal(normalizeArtist('AC/DC'), 'ac dc');
  const rank = artistRanker(LIST);
  assert.equal(rank('beyonce'), 12);
  assert.equal(rank('Weeknd'), 4);
  assert.equal(rank('Minutemen'), null);
});

test('a credit with several artists counts as the biggest one', () => {
  const rank = artistRanker(LIST);
  assert.equal(rank('Taylor Swift & Coldplay'), 3);
  assert.equal(rank('Unknown feat. U2'), 276);
  assert.equal(rank('Nobody x Nobody Else'), null);
});

const album = (id, artist, genres) => ({ id, artist, title: id.toUpperCase(), year: 2000, genres });
const catalog = [
  album('swift', 'Taylor Swift', ['Pop Rock']), album('cold', 'Coldplay', ['Pop Rock']), album('u2', 'U2', ['Pop Rock']),
  ...Array.from({ length: 30 }, (_, i) => album(`pop${i}`, `Other ${i}`, ['Pop Rock'])),
  album('minute', 'Minutemen', ['Hardcore Punk']), album('dicks', 'Dicks', ['Powerviolence']),
];

test('big artists score low, unknown ones high, and a rare genre pushes a deep cut deeper', () => {
  const score = makeAdventure(catalog, LIST);
  const s = id => score(catalog.find(a => a.id === id));
  assert.ok(s('swift') < s('cold') && s('cold') < s('u2'), 'rank 3 < 37 < 276');
  assert.ok(s('u2') < s('pop0'), 'any listed artist is more mainstream than an unlisted one with the same genre');
  assert.ok(s('minute') > s('pop0'), 'same unlisted artist status, but a rarer genre is deeper');
  for (const a of catalog) assert.ok(s(a.id) >= 0 && s(a.id) <= 1, a.id);
});

test('picking the big names puts you at the crowd-pleaser end, picking the deep cuts at the other', () => {
  const score = makeAdventure(catalog, LIST);
  const safe = { swift: [1100, 20, 0], cold: [1090, 18, 1], u2: [1080, 15, 1], minute: [900, 0, 18], dicks: [880, 0, 20] };
  const bold = { swift: [880, 0, 20], cold: [900, 1, 18], u2: [900, 1, 15], minute: [1090, 18, 0], dicks: [1100, 20, 0] };
  const a = adventureOf(catalog, safe, score), b = adventureOf(catalog, bold, score);
  assert.ok(a.position < 0.2, `crowd-pleaser end, got ${a.position}`);
  assert.equal(a.label, 'Crowd-pleaser');
  assert.ok(b.position > 0.8, `deep end, got ${b.position}`);
  assert.equal(b.label, 'Deep diver');
  assert.equal(a.mostMainstream.id, 'swift');
  assert.equal(a.deepest.id, 'u2');   // the deepest of the albums you actually picked
  assert.equal(b.deepest.id, 'dicks');
});

test('a few picks stay near the middle; no wins or no losses gives nothing', () => {
  const score = makeAdventure(catalog, LIST);
  const few = adventureOf(catalog, { swift: [1016, 1, 0], dicks: [984, 0, 1] }, score);
  assert.ok(few.position > 0.3 && few.position < 0.5, `few picks, got ${few.position}`);
  assert.equal(adventureOf(catalog, { swift: [1016, 3, 0] }, score), null);
  assert.equal(adventureOf(catalog, {}, score), null);
  assert.equal(adventureOf(catalog, { gone: [1016, 3, 2] }, score), null);   // albums that left the catalog
});

test('an even mix lands in the middle and is called a bit of both', () => {
  const score = makeAdventure(catalog, LIST);
  const mixed = { swift: [1000, 10, 10], dicks: [1000, 10, 10], cold: [1000, 10, 10], minute: [1000, 10, 10] };
  const r = adventureOf(catalog, mixed, score);
  assert.ok(Math.abs(r.position - 0.5) < 0.01);
  assert.equal(r.label, 'A bit of both');
});

// ── albums you'd probably like ─────────────────────────────────────────────────────────────────
const rec = (id, artist, year, genres, rank, title) => ({ id, artist, year, genres, rank, title: title || id.toUpperCase() });
const SUGGEST_CATALOG = [
  // what the person has picked: post-punk wins, pop rock loses
  rec('p1', 'Wire', 1979, ['Post-Punk', 'Art Punk'], 10), rec('p2', 'Gang of Four', 1979, ['Post-Punk'], 11),
  rec('r1', 'Coldplay', 2002, ['Pop Rock'], 12), rec('r2', 'U2', 1987, ['Pop Rock'], 13),
  // candidates
  rec('c1', 'Bauhaus', 1981, ['Gothic Rock', 'Post-Punk'], 20), rec('c2', 'The Fall', 1979, ['Art Punk', 'Post-Punk'], 30),
  rec('c3', 'Magazine', 1980, ['Post-Punk'], 40), rec('c4', 'Joy Division', 1979, ['Post-Punk'], 50),
  rec('c5', 'Maroon 5', 2002, ['Pop Rock'], 5), rec('c6', 'Wire', 1978, ['Post-Punk'], 60, 'Chairs Missing'),
  rec('c7', 'Cabaret Voltaire', 1980, ['Experimental Rock', 'Post-Punk'], 70, 'Live at the Roxy'),
  rec('c8', 'Polka Kings', 1975, ['Polka'], 1), rec('c9', 'Wire', 1977, ['Post-Punk'], 80, 'Pink Flag'),
  rec('c10', 'The Cure', 1980, ['Post-Punk'], 90), rec('c11', 'Siouxsie', 1981, ['Post-Punk'], 95),
];
const SUGGEST_PICKS = { p1: [1100, 6, 0], p2: [1090, 5, 0], r1: [900, 0, 5], r2: [910, 0, 4] };
const suggestOpts = (extra = {}) => ({ hidden: NO_HIDDEN, owned: new Set(), dismissed: new Set(), adventure: null, score: () => 0.5, ...extra });

test('suggestions follow what you pick: post-punk in, pop rock and polka out, nothing you have already met', () => {
  const ids = suggest(SUGGEST_CATALOG, SUGGEST_PICKS, suggestOpts()).map(s => s.album.id);
  assert.ok(ids.includes('c1') && ids.includes('c2') && ids.includes('c3'));
  assert.ok(!ids.includes('c5'), 'pop rock is what you pass over');
  assert.ok(!ids.includes('c8'), 'a genre you have not met says nothing');
  for (const id of ['p1', 'p2', 'r1', 'r2']) assert.ok(!ids.includes(id), `${id} was already picked between`);
});

test('one album per artist, and a few per genre', () => {
  const out = suggest(SUGGEST_CATALOG, SUGGEST_PICKS, suggestOpts({ take: 20 }));
  const artists = out.map(s => s.album.artist);
  assert.equal(new Set(artists).size, artists.length, 'no artist twice');
  const primary = {};
  for (const s of out) primary[s.album.genres[0]] = (primary[s.album.genres[0]] || 0) + 1;
  assert.ok(Math.max(...Object.values(primary)) <= 3, JSON.stringify(primary));
});

test('owned, dismissed, and hidden things never come back', () => {
  const base = suggest(SUGGEST_CATALOG, SUGGEST_PICKS, suggestOpts({ take: 20 })).map(s => s.album.id);
  assert.ok(base.includes('c1'), base.join());
  assert.ok(!suggest(SUGGEST_CATALOG, SUGGEST_PICKS, suggestOpts({ take: 20, owned: new Set(['c1']) })).some(s => s.album.id === 'c1'));
  assert.ok(!suggest(SUGGEST_CATALOG, SUGGEST_PICKS, suggestOpts({ take: 20, dismissed: new Set(['c1']) })).some(s => s.album.id === 'c1'));
  const noGenre = suggest(SUGGEST_CATALOG, SUGGEST_PICKS, suggestOpts({ take: 20, hidden: { ...NO_HIDDEN, genres: ['Post-Punk'] } }));
  assert.ok(noGenre.every(s => s.album.genres[0] !== 'Post-Punk'));
  const noEra = suggest(SUGGEST_CATALOG, SUGGEST_PICKS, suggestOpts({ take: 20, hidden: { ...NO_HIDDEN, eras: ['1980s'] } }));
  assert.ok(!noEra.some(s => s.album.id === 'c1'));
  const noArtist = suggest(SUGGEST_CATALOG, SUGGEST_PICKS, suggestOpts({ take: 20, hidden: { ...NO_HIDDEN, artists: ['Bauhaus'] } }));
  assert.ok(!noArtist.some(s => s.album.artist === 'Bauhaus'));
});

test('each suggestion says why, and an artist you keep picking is named with the real numbers', () => {
  const s = suggest(SUGGEST_CATALOG, SUGGEST_PICKS, suggestOpts({ take: 20 }));
  assert.equal(s.find(x => x.album.id === 'c1').because, 'Because you keep picking Post-Punk.');
  // Wire won 6 of 6 across p1; another Wire album is suggested on that evidence once it has come up twice.
  const twice = { ...SUGGEST_PICKS, p1: [1100, 6, 0] };
  const wire = suggest(SUGGEST_CATALOG, twice, suggestOpts({ take: 20 })).find(x => x.album.id === 'c6');
  assert.equal(wire.because, 'You picked Wire 6 of 6 times.');
  assert.ok(s.every(x => x.because.length > 0));
});

test('an artist seen once does not count as a favourite; live albums rank below studio ones', () => {
  const once = { p1: [1016, 1, 0], r1: [984, 0, 1] };
  const s = suggest(SUGGEST_CATALOG, once, suggestOpts({ take: 20 }));
  assert.ok(!s.some(x => /You picked/.test(x.because)));
  const full = suggest(SUGGEST_CATALOG, SUGGEST_PICKS, suggestOpts({ take: 20 }));
  const live = full.findIndex(x => x.album.id === 'c7'), studio = full.findIndex(x => x.album.id === 'c3');
  assert.ok(studio >= 0 && (live === -1 || studio < live));
});

test('no picks, or picks that lean nowhere, give no suggestions; the minimum is 20 picks', () => {
  assert.deepEqual(suggest(SUGGEST_CATALOG, {}, suggestOpts()), []);
  assert.equal(MIN_PICKS_FOR_SUGGESTIONS, 20);
  assert.equal(enoughForSuggestions({ a: [1000, 12, 20], b: [1000, 7, 3] }), false);   // 19 picks (a pick is one win)
  assert.equal(enoughForSuggestions({ a: [1000, 12, 20], b: [1000, 8, 3] }), true);
});

// ── taste maker personas ───────────────────────────────────────────────────────────────────────
const mk = (id, year, genres, artist = `Artist ${id}`) => ({ id, title: id, artist, year, genres });
// 10 albums that win 3 times each (30 picks) and 20 that lose, in the genre and decade given.
function scenario(winGenres, winYear, loseGenres = ['Polka'], loseYear = 1975) {
  const winners = Array.from({ length: 10 }, (_, i) => mk(`w${i}`, winYear, winGenres));
  const losers = Array.from({ length: 20 }, (_, i) => mk(`l${i}`, loseYear, loseGenres));
  const picks = {};
  winners.forEach(a => { picks[a.id] = [1100, 3, 0]; });
  losers.forEach(a => { picks[a.id] = [900, 0, 2]; });
  return { catalog: [...winners, ...losers], picks };
}

test('there are 25 personas, each named once, and every genre family has its own', () => {
  assert.equal(ALL_PERSONAS.length, 25);
  assert.equal(new Set(ALL_PERSONAS.map(p => p.id)).size, 25);
  assert.equal(new Set(ALL_PERSONAS.map(p => p.name)).size, 25);
  for (const f of GENRE_FAMILIES) assert.ok(GENRE_PERSONAS[f.name], f.name);
  for (const p of ALL_PERSONAS) assert.ok(p.pitch.length > 10 && !/\bbasic\b|\bboring\b/i.test(p.pitch), p.name);
});

test('you need 30 picks before there is a persona', () => {
  assert.equal(MIN_PICKS_FOR_PERSONA, 30);
  const { catalog } = scenario(['Punk Rock'], 1980);
  assert.equal(personaFor(catalog, { w0: [1100, 29, 0], l0: [900, 0, 5] }, null), null);
  assert.equal(personaFor(catalog, {}, null), null);
});

test('winning with one genre family far more than you lose with it makes you that genre\'s persona', () => {
  for (const [genre, name] of [['Punk Rock', 'The Punk Heart'], ['Jazz Fusion', 'The Night Owl'], ['Boom Bap', 'The Rhythm Scholar'], ['Death Metal', 'The Riff Keeper']]) {
    const { catalog, picks } = scenario([genre], 1983);
    assert.equal(personaFor(catalog, picks, null).persona.name, name, genre);
  }
});

test('winning with one era far more than the rest makes you that era\'s persona when no genre stands out', () => {
  for (const [year, name] of [[1962, 'The Vintage Soul'], [1983, 'The Classicist'], [1995, 'The Nineties Keeper'], [2024, 'The Right-Now Ear']]) {
    const { catalog, picks } = scenario(['Singer-Songwriter'], year, ['Singer-Songwriter'], 2005);
    assert.equal(personaFor(catalog, picks, null).persona.name, name, String(year));
  }
});

test('with nothing standing out, where you sit between the big names and the deep cuts decides', () => {
  const flat = { catalog: Array.from({ length: 30 }, (_, i) => mk(`a${i}`, 2005, ['Singer-Songwriter'])), picks: {} };
  flat.catalog.forEach((a, i) => { flat.picks[a.id] = i % 2 ? [1010, 3, 3] : [990, 3, 3]; });
  const at = position => personaFor(flat.catalog, flat.picks, { position, label: '' });
  assert.equal(at(0.1).persona.name, 'The Crowd Reader');
  assert.equal(at(0.5).persona.name, 'The Connector');
  assert.equal(at(0.95).persona.name, 'The Deep Diver');
});

test('an artist who takes a big share of your picks makes you a Loyalist', () => {
  const catalog = [
    ...['a', 'b', 'c'].flatMap(x => Array.from({ length: 3 }, (_, i) => mk(`${x}${i}`, 2000 + i * 4, ['Singer-Songwriter'], `Artist ${x}`))),
    ...Array.from({ length: 12 }, (_, i) => mk(`o${i}`, 2003, ['Singer-Songwriter'], `Other ${i}`)),
  ];
  const picks = {};
  ['a', 'b', 'c'].forEach(x => [0, 1, 2].forEach(i => { picks[`${x}${i}`] = [1050, 4, 3]; }));   // 36 wins across 3 artists
  catalog.filter(a => a.id.startsWith('o')).forEach(a => { picks[a.id] = [1000, 1, 3]; });       // 12 wins elsewhere
  assert.equal(personaFor(catalog, picks, { position: 0.5, label: '' }).persona.name, 'The Loyalist');
});

test('a runner-up is shown when it is nearly as strong', () => {
  const { catalog, picks } = scenario(['Punk Rock', 'Post-Punk'], 1983);
  const r = personaFor(catalog, picks, null);
  assert.equal(r.persona.name, 'The Punk Heart');
  assert.ok(r.also === undefined || r.also.id !== r.persona.id);
});
