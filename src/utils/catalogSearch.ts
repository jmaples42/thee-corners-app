import type { CatalogAlbum } from '../firebase/catalog';

// Lowercase, no accents, apostrophes dropped, other punctuation a space: "Ege Bamyası" and
// "ege bamyasi" are the same search, and so are "What's Going On" and "whats going on".
// (Letters that don't split into a base letter plus an accent are mapped by hand.)
const PLAIN: Record<string, string> = { 'ı': 'i', 'ø': 'o', 'ł': 'l', 'đ': 'd', 'ß': 'ss', 'æ': 'ae', 'œ': 'oe' };
export const fold = (s: string) =>
  s.toLowerCase()
    .replace(/[ıøłđßæœ]/g, c => PLAIN[c])
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/['‘’`]/g, '')
    .replace(/[^a-z0-9]+/g, ' ').trim();

// The same album under another store's naming: "(Remastered)" and "(Deluxe Edition)" tails and a
// leading "The" don't make it a different record. Used to keep one copy of an album in a list.
export const albumKey = (title: string, artist: string) =>
  `${fold(title.replace(/\s*[([][^)\]]*[)\]]/g, '')).replace(/^the /, '')}|${fold(artist).replace(/^the /, '')}`;

// Every word you typed must appear in the title or artist. Best matches first: the title itself
// (then one that starts with it), then by Rolling Stone rank so the famous one wins a tie.
export function searchCatalog(catalog: CatalogAlbum[], query: string, limit = 30): CatalogAlbum[] {
  const words = fold(query).split(' ').filter(Boolean);
  if (!words.length) return [];
  const q = words.join(' ');
  const scored: { a: CatalogAlbum; score: number }[] = [];
  for (const a of catalog) {
    const title = fold(a.title);
    const hay = `${title} ${fold(a.artist)}`;
    if (!words.every(w => hay.includes(w))) continue;
    const score = title === q ? 0 : title.startsWith(q) ? 1 : fold(a.artist).startsWith(q) ? 2 : 3;
    scored.push({ a, score });
  }
  return scored.sort((x, y) => x.score - y.score || x.a.rank - y.a.rank).slice(0, limit).map(s => s.a);
}
