// The link someone shares from Taste. Maker.: a page on the Corners site (corners.thefanlab.com/taste/p/<persona>)
// that says who they are and shows a snapshot of their taste, the way a year-end listening summary does, with a
// button to play it themselves. The page is static (one per persona, see scripts/web/build-share.js); the
// person's own bits ride along in the link. Nothing is stored anywhere, and the link carries only what is on
// the card (a name they chose to show, their top genres, era, where they sit between crowd-pleaser and deep
// diver, and their top album's id), never an email or a phone number.
export const TASTE_SHARE_BASE = 'https://corners.thefanlab.com/taste/p';

export interface TasteShareInput {
  personaId: string;
  // Shown as "From <name>". Left out when empty.
  from?: string;
  genres?: string[];
  // "1990s"
  era?: string;
  // 0 = crowd-pleaser, 1 = deep diver
  position?: number | null;
  albumId?: string;
}

const NAME_MAX = 30;
const GENRE_MAX = 24;
const GENRES_MAX = 3;
const ID_RE = /^[0-9a-f-]{36}$/i;
const ERA_RE = /^\d{4}s$/;
// RN's URLSearchParams can't build a query string, so it is done by hand.
const q = (k: string, v: string) => `${k}=${encodeURIComponent(v)}`;

export function tasteShareUrl(i: TasteShareInput): string {
  const parts: string[] = [];
  const from = (i.from ?? '').replace(/\s+/g, ' ').trim().slice(0, NAME_MAX);
  if (from) parts.push(q('from', from));
  const genres = (i.genres ?? []).map(g => g.replace(/,/g, ' ').trim().slice(0, GENRE_MAX)).filter(Boolean).slice(0, GENRES_MAX);
  if (genres.length) parts.push(q('g', genres.join(',')));
  if (i.era && ERA_RE.test(i.era)) parts.push(q('e', i.era));
  if (typeof i.position === 'number' && isFinite(i.position)) parts.push(q('p', String(Math.round(Math.min(1, Math.max(0, i.position)) * 100))));
  if (i.albumId && ID_RE.test(i.albumId)) parts.push(q('a', i.albumId));
  return `${TASTE_SHARE_BASE}/${encodeURIComponent(i.personaId)}${parts.length ? `?${parts.join('&')}` : ''}`;
}

// Persona names already start with "The", so it reads "Corners thinks I'm The Hook Hunter."
export const tasteShareMessage = (personaName: string) => `Corners thinks I'm ${personaName}. Check it out and try your own.`;
