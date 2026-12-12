// "Albums you'd probably like": from what a person keeps picking in the game, pick albums from the
// catalog they haven't met yet. Pure functions; the screen passes in what it already knows.
//
// An album scores higher when its genres, decade or artist are ones the person's picks lean toward,
// when it's about as adventurous as they are (see utils/adventure.ts), and, slightly, when it ranks
// high in the catalog (so the suggestions are good records, not just similar ones). Nothing is
// suggested that they've already picked between, own, removed from their taste page or dismissed.
import { Adventure, GameAlbum, Hidden, TastePicks, totalPicks } from './tasteGame';

// Suggestions begin after this many picks; before that there's too little to go on.
export const MIN_PICKS_FOR_SUGGESTIONS = 20;
export const SUGGESTION_COUNT = 10;
const MAX_PER_GENRE = 3;

export interface RecAlbum extends GameAlbum { rank: number }
export interface Suggestion<T extends RecAlbum = RecAlbum> { album: T; score: number; because: string }

// How far a group leans: from -0.5 (always passed over) to +0.5 (always picked), with a pull toward
// 0 when there is little evidence (a group seen twice says little).
type Lean = Map<string, number>;
function leans(groups: Map<string, { wins: number; appearances: number }>, hidden: Set<string>, minAppearances = 1): Lean {
  const out: Lean = new Map();
  for (const [name, g] of groups) if (!hidden.has(name) && g.appearances >= minAppearances) out.set(name, (g.wins + 1) / (g.appearances + 2) - 0.5);
  return out;
}

const decadeOf = (year: number) => `${Math.floor(year / 10) * 10}s`;

// Genre positions count for less the further down the album's list they are.
const GENRE_WEIGHTS = [1, 0.8, 0.6, 0.5];

interface Options<T extends RecAlbum> {
  hidden: Hidden;
  owned: Set<string>;
  // album ids the person said "not for me" to
  dismissed: Set<string>;
  adventure: Adventure<T> | null;
  score: (a: T) => number;   // utils/adventure.ts
  take?: number;
}

export function suggest<T extends RecAlbum>(catalog: T[], picks: TastePicks, o: Options<T>): Suggestion<T>[] {
  const byId = new Map(catalog.map(a => [a.id, a]));
  const genres = new Map<string, { wins: number; appearances: number }>();
  const decades = new Map<string, { wins: number; appearances: number }>();
  const artists = new Map<string, { wins: number; appearances: number }>();
  const bump = (m: typeof genres, key: string, w: number, l: number) => {
    const g = m.get(key) ?? { wins: 0, appearances: 0 };
    g.wins += w; g.appearances += w + l;
    m.set(key, g);
  };
  for (const [id, [, w, l]] of Object.entries(picks)) {
    const a = byId.get(id);
    if (!a || w + l === 0) continue;
    for (const g of new Set(a.genres ?? [])) bump(genres, g, w, l);
    if (a.year) bump(decades, decadeOf(a.year), w, l);
    if (a.artist) bump(artists, a.artist, w, l);
  }
  const hiddenGenres = new Set(o.hidden.genres), hiddenEras = new Set(o.hidden.eras), hiddenArtists = new Set(o.hidden.artists);
  const genreLean = leans(genres, hiddenGenres), eraLean = leans(decades, hiddenEras);
  // An artist has to have come up at least twice before "more of them" means anything.
  const artistLean = leans(artists, hiddenArtists, 2);

  // 0 (crowd-pleaser) to 1 (deep cut) as an album score; the person's position maps onto the same range.
  const target = o.adventure ? 0.3 + 0.55 * o.adventure.position : null;
  const maxRank = Math.max(2, ...catalog.map(a => a.rank || 0));

  const dismissed = o.dismissed;
  const scored: (Suggestion<T> & { primary: string })[] = [];
  for (const a of catalog) {
    if (picks[a.id] || o.owned.has(a.id) || dismissed.has(a.id) || a.hidden) continue;
    const tags = a.genres ?? [];
    // "Not me" on a genre, decade or artist keeps the album out altogether.
    if ((tags[0] && hiddenGenres.has(tags[0])) || (a.year && hiddenEras.has(decadeOf(a.year))) || hiddenArtists.has(a.artist)) continue;

    let genre = 0, weight = 0;
    let bestGenre = '', bestGenreLean = 0;
    tags.slice(0, GENRE_WEIGHTS.length).forEach((g, i) => {
      const lean = genreLean.get(g) ?? 0;
      genre += lean * GENRE_WEIGHTS[i];
      weight += GENRE_WEIGHTS[i];
      if (lean > bestGenreLean) { bestGenreLean = lean; bestGenre = g; }
    });
    genre = weight ? genre / weight : 0;
    const era = (a.year && eraLean.get(decadeOf(a.year))) || 0;
    const artist = artistLean.get(a.artist) ?? 0;
    const fit = target === null ? 0 : 1 - Math.min(1, Math.abs(o.score(a) - target) / 0.5);
    const quality = a.rank ? 1 - Math.log(a.rank) / Math.log(maxRank) : 0;
    // Live albums are a poorer first meeting with an artist than the studio record.
    const live = /\blive\b|\bin concert\b|\bunplugged\b/i.test(a.title) ? 0.3 : 0;
    const total = 3 * genre + 1 * era + 1.5 * artist + 0.4 * fit + 0.25 * quality - live;
    if (total <= 0.05 || (genre <= 0 && artist <= 0)) continue;   // nothing about it matches what they pick

    let because: string;
    if (artist > 0.15) { const st = artists.get(a.artist)!; because = `You picked ${a.artist} ${st.wins} of ${st.appearances} times.`; }
    else if (bestGenre) because = `Because you keep picking ${bestGenre}${era > 0.1 && a.year ? ` and the ${decadeOf(a.year)}` : ''}.`;
    else because = 'Close to what you keep picking.';
    scored.push({ album: a, score: total, because, primary: tags[0] ?? '' });
  }
  scored.sort((x, y) => y.score - x.score || x.album.rank - y.album.rank);

  // Take from the top, but one per artist and a few per genre, so ten suggestions aren't one band or one scene.
  const take = o.take ?? SUGGESTION_COUNT;
  const out: Suggestion<T>[] = [];
  const usedArtists = new Set<string>();
  const perGenre = new Map<string, number>();
  for (const s of scored) {
    if (out.length >= take) break;
    if (usedArtists.has(s.album.artist) || (perGenre.get(s.primary) ?? 0) >= MAX_PER_GENRE) continue;
    usedArtists.add(s.album.artist);
    perGenre.set(s.primary, (perGenre.get(s.primary) ?? 0) + 1);
    out.push({ album: s.album, score: s.score, because: s.because });
  }
  return out;
}

export const enoughForSuggestions = (picks: TastePicks) => totalPicks(picks) >= MIN_PICKS_FOR_SUGGESTIONS;
