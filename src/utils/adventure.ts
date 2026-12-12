// How mainstream or adventurous an album is, for the "How adventurous" line on the taste page. Two
// things go into it: how big the artist is (their rank in the bundled top-1,000 artists list, 1 = the
// biggest; not on the list at all counts as a deep cut) and how rare the album's genres are across the
// catalog. 0 is a crowd-pleaser, 1 is a deep cut. Pure functions; the list comes in as an argument.

export type ArtistList = [string, number][];

// "Beyoncé" -> "beyonce", "The Weeknd" -> "weeknd", "AC/DC" -> "ac dc".
export const normalizeArtist = (name: string) =>
  name.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/^the\s+/, '').replace(/[^a-z0-9]+/g, ' ').trim();

// An album credited to "Anderson .Paak & Cordae" counts as its biggest credited artist.
const CREDIT_SPLIT = /\s*(?:&|,|\bfeat\.?|\bft\.?|\bwith\b|\bx\b|\band\b|\/)\s*/i;

export function artistRanker(list: ArtistList): (artist: string) => number | null {
  const ranks = new Map<string, number>();
  for (const [name, rank] of list) {
    const key = normalizeArtist(name);
    if (key && (!ranks.has(key) || rank < (ranks.get(key) as number))) ranks.set(key, rank);
  }
  return artist => {
    let best: number | null = null;
    for (const part of [artist, ...artist.split(CREDIT_SPLIT)]) {
      const r = ranks.get(normalizeArtist(part));
      if (r !== undefined && (best === null || r < best)) best = r;
    }
    return best;
  };
}

interface Rated { artist: string; genres?: string[] }

const ARTIST_WEIGHT = 0.65;
const GENRE_WEIGHT = 0.35;
const GENRES_COUNTED = 3;

// One album's score from 0 (crowd-pleaser) to 1 (deep cut). `catalog` sets how common each genre is.
export function makeAdventure(catalog: Rated[], list: ArtistList): (album: Rated) => number {
  const rankOf = artistRanker(list);
  const counts = new Map<string, number>();
  for (const a of catalog) for (const g of new Set(a.genres ?? [])) counts.set(g, (counts.get(g) ?? 0) + 1);
  const biggest = Math.max(1, ...counts.values());
  const rarity = (g: string) => 1 - Math.log(1 + (counts.get(g) ?? 1)) / Math.log(1 + biggest);
  const listSize = Math.max(2, ...list.map(([, r]) => r));
  return album => {
    const rank = rankOf(album.artist);
    // On the list: from 0 (rank 1) to 0.5 (last on the list). Off it: a deep cut.
    const artist = rank === null ? 1 : (Math.log(rank) / Math.log(listSize)) * 0.5;
    const genres = (album.genres ?? []).slice(0, GENRES_COUNTED);
    const genre = genres.length ? genres.reduce((sum, g) => sum + rarity(g), 0) / genres.length : 0.5;
    return ARTIST_WEIGHT * artist + GENRE_WEIGHT * genre;
  };
}
