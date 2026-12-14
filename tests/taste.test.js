// Run with: npm run test:taste   (pure functions, no emulator)
const { test } = require('node:test');
const assert = require('node:assert');
const path = require('path');
const { execSync } = require('child_process');

const out = path.join(__dirname, '.build-taste');
execSync(`npx tsc src/utils/tasteGame.ts --outDir ${out} --module commonjs --target es2020 --skipLibCheck`,
  { cwd: path.join(__dirname, '..'), stdio: 'pipe' });
const { applyPick, choosePair, summarize, totalPicks, pairKey, entryOf, gamePool, genreOptions, inGenre, GAME_POOL_SIZE, GENRE_FAMILIES, PROMPTS, FIRST_PROMPT, choosePrompt } = require(path.join(out, 'tasteGame.js'));

const album = (id, year, label) => ({ id, title: id.toUpperCase(), artist: 'X', year, label });

test('a pick between equals moves each by half the step, and counts wins and losses', () => {
  const { winner, loser } = applyPick({}, 'a', 'b');
  assert.deepEqual(winner, [1016, 1, 0]);
  assert.deepEqual(loser, [984, 0, 1]);
});

test('beating a higher-rated album is worth more than beating a lower one', () => {
  const picks = { hi: [1200, 5, 0], lo: [800, 0, 5], me: [1000, 0, 0] };
  const upset = applyPick(picks, 'me', 'hi').winner[0] - 1000;
  const expected = applyPick(picks, 'me', 'lo').winner[0] - 1000;
  assert.ok(upset > expected);
});

test('ratings stay in balance: the winner gains what the loser loses', () => {
  const picks = { a: [1100, 3, 1], b: [950, 1, 2] };
  const { winner, loser } = applyPick(picks, 'b', 'a');
  assert.equal((winner[0] - 950) + (loser[0] - 1100), 0);
});

test('pairs are two different albums, never one against itself', () => {
  const catalog = ['a', 'b', 'c', 'd', 'e', 'f'].map(id => album(id, 1970));
  for (let i = 0; i < 200; i++) {
    const [x, y] = choosePair(catalog, {}, new Set());
    assert.notEqual(x.id, y.id);
  }
});

test('"two new albums" avoids the ones on screen, and a pair does not repeat while others are free', () => {
  const catalog = ['a', 'b', 'c', 'd', 'e', 'f'].map(id => album(id, 1970));
  for (let i = 0; i < 100; i++) {
    const [x, y] = choosePair(catalog, {}, new Set(), ['a', 'b']);
    assert.ok(!['a', 'b'].includes(x.id) && !['a', 'b'].includes(y.id));
  }
  const seen = new Set([pairKey('a', 'b'), pairKey('a', 'c')]);
  for (let i = 0; i < 200; i++) {
    const pair = pairKey(...choosePair(catalog, {}, seen).map(x => x.id));
    assert.ok(!seen.has(pair), `repeated ${pair}`);
  }
});

test('albums you have seen least come up first', () => {
  const ids = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i', 'j'];
  const catalog = ids.map(id => album(id, 1970));
  // Nine albums seen a lot, one never: the unseen one should be on screen most of the time.
  const picks = Object.fromEntries(ids.slice(0, 9).map(id => [id, [1000, 30, 30]]));
  let shown = 0;
  for (let i = 0; i < 300; i++) if (choosePair(catalog, picks, new Set()).some(x => x.id === 'j')) shown++;
  assert.ok(shown > 200, `unseen album appeared ${shown}/300`);
});

test('too few albums gives no pair', () => {
  assert.equal(choosePair([album('a', 1970)], {}, new Set()), null);
  assert.equal(choosePair([], {}, new Set()), null);
});

test('summary: top albums by rating, and the decades and labels you lean to', () => {
  const catalog = [
    album('a', 1971, 'Blue Note'), album('b', 1975, 'Blue Note'), album('c', 1994, 'Warp'),
    album('d', 1999, 'Warp'), album('e', 2001, null),
  ];
  const picks = {
    a: [1100, 6, 1], b: [1060, 5, 2], c: [900, 1, 6], d: [880, 1, 6], e: [1000, 0, 0],
  };
  const s = summarize(catalog, picks);
  assert.equal(s.picks, 13);
  assert.deepEqual(s.top.map(t => t.album.id), ['a', 'b', 'c', 'd']);
  assert.deepEqual(s.decades.map(d => d.name), ['1970s']);
  assert.deepEqual(s.labels.map(l => l.name), ['Blue Note']);
  assert.equal(totalPicks(picks), 13);
});

test('top albums are only ones you have picked at least once', () => {
  const catalog = [album('a', 1971, 'L'), album('b', 1994, 'M')];
  const s = summarize(catalog, { a: [1016, 1, 0], b: [984, 0, 1] });
  assert.deepEqual(s.top.map(t => t.album.id), ['a']);
});

test('summary needs enough evidence: a decade seen once or twice is not a trend', () => {
  const catalog = [album('a', 1971, 'L'), album('b', 1994, 'M')];
  const s = summarize(catalog, { a: [1016, 1, 0], b: [984, 0, 1] });
  assert.deepEqual(s.decades, []);
  assert.deepEqual(s.labels, []);
  assert.deepEqual(entryOf({}, 'z'), [1000, 0, 0]);
});

// ── the pool and the genre filter ──────────────────────────────────────────────────────────────
const many = (n, genres = () => []) => Array.from({ length: n }, (_, i) => ({ ...album(`a${i}`, 1970), genres: genres(i) }));

test('the game draws from the first 1,000 albums in catalog order', () => {
  const catalog = many(1500);
  const pool = gamePool(catalog);
  assert.equal(pool.length, GAME_POOL_SIZE);
  assert.equal(pool[0].id, 'a0');
  assert.equal(pool[999].id, 'a999');
  assert.equal(gamePool(many(40)).length, 40);
});

test('genre options: families first, then single genres with enough albums, most common first', () => {
  const pool = many(60, i => (i < 30 ? ['Singer-Songwriter', 'Folk Rock'] : i < 45 ? ['Jazz'] : i < 50 ? ['Polka'] : ['Singer-Songwriter']));
  const opts = genreOptions(pool);
  // Folk & Country (30), Rock (30) and Jazz (15) are families; Polka has only 5 albums so it isn't offered.
  assert.deepEqual(opts.map(o => o.name), ['Rock', 'Jazz', 'Folk & Country', 'Singer-Songwriter', 'Folk Rock']);
  assert.equal(opts.find(o => o.name === 'Singer-Songwriter').count, 40);
  assert.equal(opts.find(o => o.name === 'Folk Rock').count, 30);
});

test('a genre counts an album once even if it is listed twice', () => {
  const pool = many(12, () => ['Rock', 'Rock']);
  assert.equal(genreOptions(pool).find(o => o.name === 'Rock').count, 12);   // the family counts it once too
});

test('filtering by genre keeps only albums with it; no genre means no filter', () => {
  const pool = many(20, i => (i % 2 ? ['Jazz'] : ['Singer-Songwriter']));
  assert.equal(inGenre(pool, 'Jazz').length, 10);
  assert.ok(inGenre(pool, 'Jazz').every(a => a.genres.includes('Jazz')));
  assert.equal(inGenre(pool, null).length, 20);
  assert.equal(inGenre(pool, 'Polka').length, 0);
  assert.equal(inGenre([{ id: 'x' }], 'Jazz').length, 0);   // albums with no genres never match
});

test('pairs drawn from a genre-filtered pool only contain that genre', () => {
  const pool = many(200, i => (i % 4 === 0 ? ['Jazz'] : ['Rock']));
  const jazz = inGenre(pool, 'Jazz');
  const seen = new Set();
  for (let i = 0; i < 100; i++) {
    const [a, b] = choosePair(jazz, {}, seen);
    assert.ok(a.genres.includes('Jazz') && b.genres.includes('Jazz'));
    assert.notEqual(a.id, b.id);
  }
});

// ── genre families ───────────────────────────────────────────────────────────────────────────
const fam = name => GENRE_FAMILIES.find(f => f.name === name).has;

test('the families are in a fixed order, broad ones first', () => {
  assert.deepEqual(GENRE_FAMILIES.map(f => f.name), [
    'Rock', 'Indie', 'Punk', 'Hardcore', 'Metal', 'Pop', 'Hip Hop', 'Soul & R&B', 'Jazz', 'Blues',
    'Folk & Country', 'Electronic', 'Experimental', 'Reggae & World', 'Classical',
  ]);
});

test('Punk takes every punk tag, Hardcore takes hardcore punk and post-hardcore but not hardcore hip hop', () => {
  for (const g of ['Punk Rock', 'Post-Punk', 'Hardcore Punk', 'Pop Punk', 'Art Punk', 'Proto-Punk']) assert.ok(fam('Punk')(g), g);
  assert.ok(!fam('Punk')('Hard Rock'));
  for (const g of ['Hardcore Punk', 'Post-Hardcore', 'Melodic Hardcore']) assert.ok(fam('Hardcore')(g), g);
  assert.ok(!fam('Hardcore')('Hardcore Hip Hop'));
  assert.ok(!fam('Hardcore')('Hard Bop'));
});

test('Hip Hop takes the hip hop and rap tags; Jazz takes the jazz and bop tags but not jazz rap', () => {
  for (const g of ['Hip Hop', 'Conscious Hip Hop', 'Hardcore Hip Hop', 'Boom Bap', 'Pop Rap', 'Gangsta Rap', 'Jazz Rap', 'Trap']) assert.ok(fam('Hip Hop')(g), g);
  assert.ok(!fam('Hip Hop')('Rapture'));
  for (const g of ['Jazz', 'Hard Bop', 'Post-Bop', 'Bebop', 'Free Jazz', 'Jazz Fusion', 'Vocal Jazz']) assert.ok(fam('Jazz')(g), g);
  assert.ok(!fam('Jazz')('Jazz Rap'));
  assert.ok(!fam('Jazz')('Bossa Nova'));
});

test('the other families take their own tags and leave out look-alikes', () => {
  for (const g of ['Hard Rock', 'Post-Rock', 'Blues Rock', 'Rock']) assert.ok(fam('Rock')(g), g);
  for (const g of ['Indie Rock', 'Indie Pop', 'Shoegaze', 'Dream Pop', 'Grunge', 'Alternative Rock', 'Emo']) assert.ok(fam('Indie')(g), g);
  assert.ok(!fam('Indie')('Alternative R&B') && !fam('Indie')('Alternative Dance'));
  for (const g of ['Heavy Metal', 'Death Metal', 'Metalcore', 'Doom Metal', 'Sludge Metal']) assert.ok(fam('Metal')(g), g);
  for (const g of ['Dance-Pop', 'Synthpop', 'Art Pop', 'New Wave', 'Pop Rock']) assert.ok(fam('Pop')(g), g);
  assert.ok(!fam('Pop')('Popular Music Of Nowhere'));
  for (const g of ['Neo-Soul', 'Contemporary R&B', 'Funk', 'Rhythm & Blues', 'Southern Soul']) assert.ok(fam('Soul & R&B')(g), g);
  assert.ok(fam('Blues')('Delta Blues') && fam('Blues')('Blues Rock') && !fam('Blues')('Rhythm & Blues'));
  for (const g of ['Folk Rock', 'Country', 'Alt-Country', 'Americana', 'Bluegrass', 'Indie Folk']) assert.ok(fam('Folk & Country')(g), g);
  for (const g of ['Ambient', 'Techno', 'House', 'Trip Hop', 'Synth Funk', 'Drone', 'IDM']) assert.ok(fam('Electronic')(g), g);
  assert.ok(!fam('Electronic')('Folk'));
  for (const g of ['Experimental Rock', 'Avant-Garde Jazz', 'Progressive Rock', 'Krautrock', 'Noise Rock']) assert.ok(fam('Experimental')(g), g);
  for (const g of ['Reggae', 'Ska', 'Afrobeat', 'Bossa Nova', 'Tropicália', 'Latin Jazz']) assert.ok(fam('Reggae & World')(g), g);
  for (const g of ['Contemporary Classical', 'Chamber Music', 'Opera', 'Film Score']) assert.ok(fam('Classical')(g), g);
});

test('filtering by a family keeps albums with any of its tags', () => {
  const pool = [
    { id: 'a', genres: ['Post-Punk', 'Art Rock'] }, { id: 'b', genres: ['Punk Rock'] }, { id: 'c', genres: ['Hardcore Hip Hop'] },
    { id: 'd', genres: ['Hard Bop'] }, { id: 'e', genres: ['Jazz Rap', 'Conscious Hip Hop'] }, { id: 'f', genres: [] }, { id: 'g' },
  ];
  assert.deepEqual(inGenre(pool, 'Punk').map(a => a.id), ['a', 'b']);
  assert.deepEqual(inGenre(pool, 'Hardcore').map(a => a.id), []);
  assert.deepEqual(inGenre(pool, 'Hip Hop').map(a => a.id), ['c', 'e']);
  assert.deepEqual(inGenre(pool, 'Jazz').map(a => a.id), ['d']);
  assert.deepEqual(inGenre(pool, 'Rock').map(a => a.id), ['a', 'b']);   // an album can be in several families
  assert.deepEqual(inGenre(pool, 'Art Rock').map(a => a.id), ['a']);   // a plain genre still matches exactly
});

test('the families come first among the options, with no duplicate of a family name', () => {
  const pool = many(120, i => (i < 30 ? ['Hip Hop'] : i < 60 ? ['Post-Punk'] : i < 90 ? ['Jazz', 'Hard Bop'] : ['Singer-Songwriter']));
  const names = genreOptions(pool).map(o => o.name);
  assert.deepEqual(names.slice(0, 3), ['Punk', 'Hip Hop', 'Jazz']);   // Hardcore has none here
  assert.equal(names.filter(n => n === 'Hip Hop').length, 1);
  assert.ok(names.includes('Singer-Songwriter') && names.includes('Post-Punk'));
});

test('the raw genres after the families are capped', () => {
  const pool = many(240, i => ['Raw' + (i % 20)]);   // 20 genres, 12 albums each, none in a family
  assert.equal(genreOptions(pool).length, 6);
});

// ── the question above the pair ────────────────────────────────────────────────────────────────
test('a first visit gets the first line; after that a different line every time', () => {
  assert.equal(choosePrompt(0, null), FIRST_PROMPT);
  assert.equal(FIRST_PROMPT, 'Which turns your crank?');
  for (const last of PROMPTS) {
    for (let i = 0; i < 50; i++) {
      const p = choosePrompt(3, last);
      assert.notEqual(p, last);
      assert.ok(PROMPTS.includes(p));
    }
  }
});

test('every line is reachable and the random edge cases stay in range', () => {
  const seen = new Set();
  for (let i = 0; i < PROMPTS.length; i++) seen.add(choosePrompt(2, null, () => i / PROMPTS.length));
  assert.equal(seen.size, PROMPTS.length);
  assert.ok(PROMPTS.includes(choosePrompt(2, PROMPTS[0], () => 0.9999999)));
  assert.equal(new Set(PROMPTS).size, PROMPTS.length);   // no line is listed twice
});

// ── top genres, artists, and taking things off ─────────────────────────────────────────────────
const tagged = (id, year, artist, genres, label) => ({ ...album(id, year, label), artist, genres });

test('summary: the genres and artists you lean to, counted across every album that has them', () => {
  const catalog = [
    tagged('a', 1980, 'Minutemen', ['Post-Punk', 'Punk Rock']), tagged('b', 1981, 'Minutemen', ['Post-Punk']),
    tagged('c', 1982, 'Minutemen', ['Hardcore Punk']), tagged('d', 2000, 'Coldplay', ['Pop Rock']),
    tagged('e', 2002, 'Coldplay', ['Pop Rock']), tagged('f', 2008, 'U2', ['Pop Rock', 'Post-Punk']),
  ];
  const picks = { a: [1100, 5, 1], b: [1080, 4, 1], c: [1050, 3, 0], d: [900, 1, 5], e: [900, 1, 4], f: [950, 1, 3] };
  const s = summarize(catalog, picks);
  // Post-Punk: a, b, f = 10 wins of 18 appearances; Punk Rock: 5 of 6 (needs 5 appearances, has 6).
  assert.deepEqual(s.genres.map(g => g.name), ['Punk Rock', 'Post-Punk']);
  assert.equal(s.genres[0].wins, 5);
  assert.deepEqual(s.artists.map(a => a.name), ['Minutemen']);   // Coldplay and U2 mostly lost
  assert.equal(s.artists[0].wins, 12);
  assert.equal(s.artists[0].appearances, 14);
});

test('summary: a genre needs five appearances, an artist three', () => {
  const catalog = [tagged('a', 1980, 'X', ['Polka']), tagged('b', 1990, 'Y', ['Polka'])];
  const s = summarize(catalog, { a: [1100, 3, 0], b: [1100, 1, 0] });
  assert.deepEqual(s.genres, []);                   // 4 appearances
  assert.deepEqual(s.artists.map(a => a.name), ['X']);   // 3 appearances, all wins
});

test('hidden names are left out and the next one moves up', () => {
  const catalog = [
    tagged('a', 1971, 'A', ['Folk'], 'L1'), tagged('b', 1972, 'B', ['Jazz'], 'L2'), tagged('c', 1995, 'C', ['Soul'], 'L3'),
  ];
  const picks = { a: [1100, 6, 0], b: [1080, 5, 0], c: [1060, 4, 0] };
  assert.deepEqual(summarize(catalog, picks).genres.map(g => g.name), ['Folk', 'Jazz']);
  const h = summarize(catalog, picks, { genres: ['Folk'], eras: ['1970s'], artists: ['B'], labels: ['L1'] });
  assert.deepEqual(h.genres.map(g => g.name), ['Jazz']);
  assert.deepEqual(h.decades.map(d => d.name), ['1990s']);   // the 1970s are hidden; the 1990s move up
  assert.deepEqual(h.artists.map(a => a.name), ['A', 'C']);   // B hidden, C moves up
  assert.deepEqual(h.labels.map(l => l.name), ['L2', 'L3']);   // L1 hidden
  // Hiding doesn't touch the ranking or the top albums.
  assert.deepEqual(h.top.map(t => t.album.id), ['a', 'b', 'c']);
  assert.equal(h.picks, 15);
  // Names that don't exist are harmless.
  assert.deepEqual(summarize(catalog, picks, { genres: ['Polka'] }).genres.length, 2);
});

// ---- the share link (src/utils/tasteShare.ts) ----
execSync(`npx tsc src/utils/tasteShare.ts src/utils/persona.ts --outDir ${out} --module commonjs --target es2020 --skipLibCheck`,
  { cwd: path.join(__dirname, '..'), stdio: 'pipe' });
const { tasteShareUrl, tasteShareMessage, TASTE_SHARE_BASE } = require(path.join(out, 'tasteShare.js'));
const { ALL_PERSONAS } = require(path.join(out, 'persona.js'));

test('the share message names the persona and asks them to try their own', () => {
  assert.equal(tasteShareMessage('The Hook Hunter'), "Corners thinks I'm The Hook Hunter. Check it out and try your own.");
});

test('the share link carries the persona and the snapshot, and nothing else', () => {
  const id = 'c1fa4d2c-ec62-37d5-b01d-6df7f8fd2c90';
  const url = tasteShareUrl({ personaId: 'hook-hunter', from: ' Jonee ', genres: ['Pop', 'Soul & R&B', 'Hip Hop', 'Jazz'], era: '1990s', position: 0.624, albumId: id });
  assert.equal(url, `${TASTE_SHARE_BASE}/hook-hunter?from=Jonee&g=Pop%2CSoul%20%26%20R%26B%2CHip%20Hop&e=1990s&p=62&a=${id}`);
});

test('the share link leaves out what is missing or not valid', () => {
  assert.equal(tasteShareUrl({ personaId: 'deep-diver' }), `${TASTE_SHARE_BASE}/deep-diver`);
  const url = tasteShareUrl({ personaId: 'deep-diver', from: '   ', era: 'the nineties', position: null, albumId: 'not an id', genres: ['', ' '] });
  assert.equal(url, `${TASTE_SHARE_BASE}/deep-diver`);
});

test('a long name is cut, and the position stays between 0 and 100', () => {
  const url = tasteShareUrl({ personaId: 'x', from: 'a'.repeat(80), position: 3 });
  assert.ok(url.includes(`from=${'a'.repeat(30)}&`));
  assert.ok(url.endsWith('p=100'));
});

test('every persona id is safe to put in a link', () => {
  for (const p of ALL_PERSONAS) assert.match(p.id, /^[a-z0-9-]+$/);
  assert.equal(new Set(ALL_PERSONAS.map(p => p.id)).size, ALL_PERSONAS.length);
});
