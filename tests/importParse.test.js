// Run with: npm run test:import   (pure functions, no network)
const { test } = require('node:test');
const assert = require('node:assert');
const { parsePage, parseText, robotsAllows, splitHeading } = require('../scripts/catalog/importer');

// The two layouts a numbered list page can use for the rank marker, plus things that are not albums.
const PAGE = `<html><head><title>The 3 Best Albums of 2026 | Example</title></head><body>
<div role="heading" aria-level="3" class="h">3.</div><h2>Feeble Little Horse: <em>bitknot</em></h2><p>Review text we ignore.</p>
<h2>2.</h2><h2>Kelela: <em>new avatar</em></h2><p>More text.</p>
<div role="heading" aria-level="3">1.</div><h2>Armand Hammer: <em>Snakes &amp; Ladders</em></h2>
<h2>Comments</h2></body></html>`;

test('a numbered list page gives rank, artist and album, in both rank-marker layouts', () => {
  const { pageTitle, entries } = parsePage(PAGE);
  assert.equal(pageTitle, 'The 3 Best Albums of 2026 | Example');
  assert.deepEqual(entries, [
    { rank: 3, artist: 'Feeble Little Horse', title: 'bitknot' },
    { rank: 2, artist: 'Kelela', title: 'new avatar' },
    { rank: 1, artist: 'Armand Hammer', title: 'Snakes & Ladders' },
  ]);
});

test('the italic marks the album, so colons in titles survive', () => {
  assert.deepEqual(splitHeading('The Band: <em>Music: From Big Pink</em>'), { artist: 'The Band', title: 'Music: From Big Pink' });
  assert.deepEqual(splitHeading('Björk – Vespertine'), { artist: 'Björk', title: 'Vespertine' });
});

test('plain headings shaped like "N. Artist: Album" work without a rank marker', () => {
  const html = '<h2>1. A: First</h2><h2>2. B: Second</h2><h2>3. C: Third</h2><h2>Share this</h2>';
  assert.deepEqual(parsePage(html).entries.map(e => [e.rank, e.artist, e.title]), [[1, 'A', 'First'], [2, 'B', 'Second'], [3, 'C', 'Third']]);
});

test('a schema.org ItemList is read when there are no headings', () => {
  const ld = { '@type': 'ItemList', itemListElement: [{ position: 1, name: 'A – One' }, { position: 2, name: 'B – Two' }] };
  const html = `<script type="application/ld+json">${JSON.stringify(ld)}</script>`;
  assert.deepEqual(parsePage(html).entries, [{ rank: 1, artist: 'A', title: 'One' }, { rank: 2, artist: 'B', title: 'Two' }]);
});

test('pasted text: ranks optional, several separators, either order', () => {
  assert.deepEqual(parseText('1. Radiohead – OK Computer\nBjörk: Debut\n\nNirvana - Nevermind\nnot a line'), [
    { rank: 1, artist: 'Radiohead', title: 'OK Computer' },
    { rank: null, artist: 'Björk', title: 'Debut' },
    { rank: null, artist: 'Nirvana', title: 'Nevermind' },
  ]);
  assert.deepEqual(parseText('OK Computer – Radiohead', false), [{ rank: null, artist: 'Radiohead', title: 'OK Computer' }]);
  assert.deepEqual(parseText('Nevermind by Nirvana', false), [{ rank: null, artist: 'Nirvana', title: 'Nevermind' }]);
});

test('robots.txt: longest rule wins, Allow beats Disallow on a tie, only the * group counts', () => {
  const robots = `User-agent: BadBot\nDisallow: /\n\nUser-agent: *\nDisallow: /*?\nAllow: /*?page\nDisallow: /search\nDisallow: /private/\n`;
  assert.equal(robotsAllows(robots, '/story/best-albums-2026/'), true);
  assert.equal(robotsAllows(robots, '/story/x?utm=1'), false);
  assert.equal(robotsAllows(robots, '/story/x?page=2'), true);
  assert.equal(robotsAllows(robots, '/search?q=a'), false);
  assert.equal(robotsAllows(robots, '/private/thing'), false);
  assert.equal(robotsAllows('', '/anything'), true);
});
