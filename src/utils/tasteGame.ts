// The "Taste. Maker." album game: pick the cover you'd rather own, and every pick moves two albums
// in a private ranking (Elo, like chess ratings: beating a well-rated album counts for more).
// Pure functions only; saving lives in firebase/taste.ts.

// [rating, wins, losses] per album id.
export type TasteEntry = [number, number, number];
export type TastePicks = Record<string, TasteEntry>;

export const START_RATING = 1000;
const K = 32;
// You need this many picks before there's anything worth summarising.
export const MIN_PICKS_FOR_TASTE = 5;

export interface GameAlbum {
  id: string;
  title: string;
  artist: string;
  year: number;
  cover?: string;
  label?: string;
  genres?: string[];
  hidden?: boolean;
}

// The game draws from the first 1,000 albums in the catalog's own order (the Rolling Stone 500, then the
// next most-listed records), so most covers are ones people have a chance of knowing.
export const GAME_POOL_SIZE = 1000;
// A genre is only offered as a filter if the pool has at least this many albums in it, so a filtered
// game doesn't run dry.
export const MIN_GENRE_ALBUMS = 12;
const MAX_GENRE_OPTIONS = 6;

// Broad families that sit first among the filters. Raw genre tags are too fine to browse by (an album
// is "Post-Punk", not "Punk"), so each family matches every tag that belongs to it. An album can belong
// to several (Post-Punk is in Punk and in Rock); a family only shows up if the pool has enough in it.
export interface GenreFamily { name: string; has: (genre: string) => boolean }
export const GENRE_FAMILIES: GenreFamily[] = [
  { name: 'Rock', has: g => /rock/i.test(g) },
  { name: 'Indie', has: g => /indie|alternative (rock|pop)|^alternative$|shoegaze|dream pop|grunge|britpop|slacker|jangle|noise pop|twee|\bemo\b/i.test(g) },
  { name: 'Punk', has: g => /punk/i.test(g) },
  // Hardcore punk and what grew from it; "Hardcore Hip Hop" is hip hop, not this.
  { name: 'Hardcore', has: g => /hardcore/i.test(g) && !/hip.?hop|rap/i.test(g) },
  { name: 'Metal', has: g => /metal|grindcore|\bdoom\b|sludge/i.test(g) },
  { name: 'Pop', has: g => /\bpop\b|synth-?pop|new wave|sophisti/i.test(g) },
  { name: 'Hip Hop', has: g => /hip.?hop|\brap\b|boom bap|trap/i.test(g) },
  { name: 'Soul & R&B', has: g => /soul|r&b|rhythm & blues|funk|motown|new jack|doo.?wop|gospel/i.test(g) },
  // "Jazz Rap" is hip hop that borrows from jazz, so it stays out of Jazz.
  { name: 'Jazz', has: g => (/jazz|\bbop\b|bebop/i.test(g)) && !/jazz rap/i.test(g) },
  { name: 'Blues', has: g => /blues/i.test(g) && !/rhythm/i.test(g) },
  { name: 'Folk & Country', has: g => /folk|country|americana|bluegrass|honky|western|outlaw/i.test(g) },
  { name: 'Electronic', has: g => /electr|techno|\bhouse\b|ambient|\bidm\b|downtempo|trip hop|drum and bass|dubstep|trance|glitch|synth|drone|dance|disco|jungle|industrial/i.test(g) },
  { name: 'Experimental', has: g => /experimental|avant|progressive|\bprog\b|krautrock|post-rock|math rock|noise|plunderphonics|musique/i.test(g) },
  { name: 'Reggae & World', has: g => /reggae|\bska\b|\bdub\b|afro|latin|world|samba|bossa|salsa|highlife|calypso|tropic|brazil|cumbia|african|flamenco|fado/i.test(g) },
  { name: 'Classical', has: g => /classical|chamber music|orchestral|opera|soundtrack|film score|minimalis/i.test(g) },
];
const familyOf = (name: string) => GENRE_FAMILIES.find(f => f.name === name);

// The question above the pair. A first visit always gets the first line; after that it changes every
// time you open the game, and never repeats the line you saw last.
export const FIRST_PROMPT = 'Which turns your crank?';
export const PROMPTS = [
  FIRST_PROMPT,
  'Which is your ride or die?',
  'Which speaks to you?',
  'Which is your BFF?',
  "Which one's going on repeat?",
  "Which one's coming home with you?",
  'Which one makes the mixtape?',
  'Which one do you put on first?',
  'Pick a side.',
  'Desert island: this one or that one?',
];
export function choosePrompt(visits: number, last: string | null, rand: () => number = Math.random): string {
  if (visits <= 0) return FIRST_PROMPT;
  const options = PROMPTS.filter(p => p !== last);
  return options[Math.min(options.length - 1, Math.floor(rand() * options.length))];
}

export const gamePool = <T extends GameAlbum>(catalog: T[]): T[] => catalog.slice(0, GAME_POOL_SIZE);

// The filters to offer: the families first, then the most common single genres. { name, count } over
// the albums each would leave in the game.
export function genreOptions(pool: { genres?: string[] }[], minAlbums = MIN_GENRE_ALBUMS, take = MAX_GENRE_OPTIONS) {
  const families = GENRE_FAMILIES
    .map(f => ({ name: f.name, count: pool.filter(a => (a.genres ?? []).some(f.has)).length }))
    .filter(f => f.count >= minAlbums);
  const taken = new Set(GENRE_FAMILIES.map(f => f.name));
  const counts = new Map<string, number>();
  for (const a of pool) for (const g of new Set(a.genres ?? [])) if (!taken.has(g)) counts.set(g, (counts.get(g) ?? 0) + 1);
  const genres = [...counts.entries()]
    .filter(([, n]) => n >= minAlbums)
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name))
    .slice(0, take);
  return [...families, ...genres];
}

// The pool narrowed to one filter (null = none): a family matches any of its tags, a genre matches itself.
export const inGenre = <T extends { genres?: string[] }>(pool: T[], genre: string | null): T[] => {
  if (!genre) return pool;
  const family = familyOf(genre);
  return pool.filter(a => (a.genres ?? []).some(g => (family ? family.has(g) : g === genre)));
};

export const entryOf = (picks: TastePicks, id: string): TasteEntry => picks[id] ?? [START_RATING, 0, 0];

// The new entries for the winner and the loser of one pick.
export function applyPick(picks: TastePicks, winnerId: string, loserId: string): { winner: TasteEntry; loser: TasteEntry } {
  const [rw, ww, lw] = entryOf(picks, winnerId);
  const [rl, wl, ll] = entryOf(picks, loserId);
  const expectedWin = 1 / (1 + Math.pow(10, (rl - rw) / 400));
  const delta = K * (1 - expectedWin);
  return {
    winner: [Math.round(rw + delta), ww + 1, lw],
    loser: [Math.round(rl - delta), wl, ll + 1],
  };
}

export const totalPicks = (picks: TastePicks) =>
  Object.values(picks).reduce((n, e) => n + e[1], 0);

export const pairKey = (a: string, b: string) => (a < b ? `${a}|${b}` : `${b}|${a}`);

// Two albums to choose between. The first leans to ones you've seen least (so everything gets a
// look); the second is one of a handful of others, whichever is closest in rating (so the choice is
// a real one, not a classic against a flop). `avoid` keeps the albums on screen from coming straight
// back after "two new albums"; `seenPairs` stops the same pair repeating.
export function choosePair<T extends GameAlbum>(
  catalog: T[],
  picks: TastePicks,
  seenPairs: Set<string>,
  avoid: string[] = [],
  rand: () => number = Math.random,
): [T, T] | null {
  let pool = catalog.filter(a => !avoid.includes(a.id));
  if (pool.length < 2) pool = catalog;
  if (pool.length < 2) return null;

  const weights = pool.map(a => { const e = entryOf(picks, a.id); return 1 / (1 + e[1] + e[2]); });
  let r = rand() * weights.reduce((x, y) => x + y, 0);
  let first = pool[pool.length - 1];
  for (let i = 0; i < pool.length; i++) { r -= weights[i]; if (r <= 0) { first = pool[i]; break; } }

  const others = pool.filter(a => a.id !== first.id);
  const sample: T[] = [];
  const copy = [...others];
  for (let i = 0; i < 8 && copy.length > 0; i++) sample.push(copy.splice(Math.floor(rand() * copy.length), 1)[0]);
  const fresh = sample.filter(a => !seenPairs.has(pairKey(first.id, a.id)));
  const candidates = fresh.length > 0 ? fresh : sample;
  const rating = entryOf(picks, first.id)[0];
  candidates.sort((a, b) => Math.abs(entryOf(picks, a.id)[0] - rating) - Math.abs(entryOf(picks, b.id)[0] - rating));
  const second = candidates[0];

  return rand() < 0.5 ? [first, second] : [second, first];
}

// Things a person has taken off their taste page ("that's not me"), by kind. Saved with their picks;
// the page leaves them out and the next-best take their place.
export interface Hidden { genres: string[]; eras: string[]; artists: string[]; labels: string[]; albums: string[] }
export type HiddenKind = keyof Hidden;
export const NO_HIDDEN: Hidden = { genres: [], eras: [], artists: [], labels: [], albums: [] };

// How often albums from a group (a genre, a decade, an artist, a label) won when they came up.
export interface Lean { name: string; winRate: number; appearances: number; wins: number }

export interface TasteSummary<T extends GameAlbum = GameAlbum> {
  picks: number;
  top: { album: T; rating: number; wins: number; losses: number }[];
  genres: Lean[];
  decades: Lean[];
  artists: Lean[];
  labels: Lean[];
}

// Albums you've picked, best first. The page shows a few and opens up to this many.
export const MAX_TOP_ALBUMS = 100;

type Group = { appearances: number; wins: number };

// A group needs this many appearances before it counts as a lean, and only the ones that won more
// often than they lost are listed. Hidden names are skipped before the list is cut, so the next one
// moves up.
const MIN_APPEARANCES = { genres: 5, decades: 4, artists: 3, labels: 4 };
const TAKE = { genres: 8, decades: 5, artists: 8, labels: 3 };

function leaders(groups: Map<string, Group>, minAppearances: number, take: number, hidden: string[]): Lean[] {
  const skip = new Set(hidden);
  return [...groups.entries()]
    .filter(([name, g]) => g.appearances >= minAppearances && !skip.has(name))
    .map(([name, g]) => ({ name, winRate: g.wins / g.appearances, appearances: g.appearances, wins: g.wins }))
    .filter(g => g.winRate > 0.5)
    .sort((a, b) => b.winRate - a.winRate || b.appearances - a.appearances || a.name.localeCompare(b.name))
    .slice(0, take);
}

export function summarize<T extends GameAlbum>(catalog: T[], picks: TastePicks, hidden: Partial<Hidden> = {}): TasteSummary<T> {
  const byId = new Map(catalog.map(a => [a.id, a]));
  const genres = new Map<string, Group>();
  const decades = new Map<string, Group>();
  const artists = new Map<string, Group>();
  const labels = new Map<string, Group>();
  const top: TasteSummary<T>['top'] = [];
  const bump = (m: Map<string, Group>, key: string, wins: number, losses: number) => {
    const g = m.get(key) ?? { appearances: 0, wins: 0 };
    g.appearances += wins + losses;
    g.wins += wins;
    m.set(key, g);
  };
  for (const [id, [rating, wins, losses]] of Object.entries(picks)) {
    const album = byId.get(id);
    if (!album || wins + losses === 0) continue;
    // Only albums you have actually picked can be among your favourites (but a loss still counts
    // towards the patterns below).
    if (wins > 0) top.push({ album, rating, wins, losses });
    for (const g of new Set(album.genres ?? [])) bump(genres, g, wins, losses);
    if (album.year) bump(decades, `${Math.floor(album.year / 10) * 10}s`, wins, losses);
    if (album.artist) bump(artists, album.artist, wins, losses);
    if (album.label) bump(labels, album.label, wins, losses);
  }
  top.sort((a, b) => b.rating - a.rating || b.wins - a.wins);
  return {
    picks: totalPicks(picks),
    top: top.slice(0, MAX_TOP_ALBUMS),
    genres: leaders(genres, MIN_APPEARANCES.genres, TAKE.genres, hidden.genres ?? []),
    decades: leaders(decades, MIN_APPEARANCES.decades, TAKE.decades, hidden.eras ?? []),
    artists: leaders(artists, MIN_APPEARANCES.artists, TAKE.artists, hidden.artists ?? []),
    labels: leaders(labels, MIN_APPEARANCES.labels, TAKE.labels, hidden.labels ?? []),
  };
}

// ── how adventurous your picks are ─────────────────────────────────────────────────────────────
// Where your picks sit between crowd-pleaser and deep cut, judged against what you were offered: the
// albums you chose score higher or lower than the ones you passed over. `score` rates one album from
// 0 (crowd-pleaser) to 1 (deep cut), see utils/adventure.ts. Early on the result stays near the middle,
// since a few picks say little.
export interface Adventure<T extends GameAlbum = GameAlbum> {
  position: number;          // 0 = crowd-pleaser, 1 = deep diver
  label: string;
  mostMainstream?: T;        // among the albums you picked
  deepest?: T;
}

const ADVENTURE_LABELS = ['Crowd-pleaser', 'Mostly mainstream', 'A bit of both', 'Adventurous', 'Deep diver'];
// A tilt of this much (chosen albums that much deeper than passed-over ones) is the far end of the line.
const FULL_TILT = 0.25;
// Picks it takes to count for half: 15 picks say half as much as they would after many.
const HALF_WEIGHT_PICKS = 15;

export function adventureOf<T extends GameAlbum>(catalog: T[], picks: TastePicks, score: (a: T) => number): Adventure<T> | null {
  const byId = new Map(catalog.map(a => [a.id, a]));
  let winSum = 0, wins = 0, lossSum = 0, losses = 0;
  const picked: { album: T; value: number }[] = [];
  for (const [id, [, w, l]] of Object.entries(picks)) {
    const album = byId.get(id);
    if (!album) continue;
    const value = score(album);
    winSum += value * w; wins += w;
    lossSum += value * l; losses += l;
    if (w > 0) picked.push({ album, value });
  }
  if (wins === 0 || losses === 0) return null;
  const tilt = winSum / wins - lossSum / losses;
  const n = totalPicks(picks);
  const strength = n / (n + HALF_WEIGHT_PICKS);
  const position = Math.min(1, Math.max(0, 0.5 + (tilt / (2 * FULL_TILT)) * strength));
  picked.sort((a, b) => a.value - b.value);
  const fewest = picked[0], most = picked[picked.length - 1];
  return {
    position,
    label: ADVENTURE_LABELS[Math.min(ADVENTURE_LABELS.length - 1, Math.floor(position * ADVENTURE_LABELS.length))],
    mostMainstream: fewest && most && fewest.album.id !== most.album.id ? fewest.album : undefined,
    deepest: fewest && most && fewest.album.id !== most.album.id ? most.album : undefined,
  };
}
