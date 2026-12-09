// Finding an artist or an album to put on your profile. Deezer's public search needs no key and
// no sign-in, and it is the one free catalogue that has artist photos as well as covers (iTunes
// has covers only). The picture URLs it returns are permanent CDN links, so we store them as-is.
// Nothing here talks to a streaming account: it is a catalogue lookup, not a Spotify/Apple link.

export interface ArtistHit {
  id: string;
  name: string;
  image?: string;
}

export interface AlbumHit {
  id: string;
  title: string;
  artist: string;
  cover?: string;
  // 'album', 'ep' or 'single' (Deezer's record_type).
  kind?: string;
  year?: number;
}

const API = 'https://api.deezer.com';

// An artist without a photo comes back with an empty image hash ("/artist//250x250…").
const real = (url?: string) => (url && !url.includes('/artist//') && !url.includes('/cover//') ? url : undefined);

async function getJson(path: string): Promise<any | null> {
  try {
    const res = await fetch(`${API}${path}`);
    if (!res.ok) return null;
    const json = await res.json();
    // Deezer answers 200 with an error body when something is wrong (rate limit, bad query).
    return json?.error ? null : json;
  } catch {
    return null;
  }
}

// null means the lookup itself failed (so the UI can say "couldn't search"); [] means no matches.
export async function searchArtists(q: string): Promise<ArtistHit[] | null> {
  const term = q.trim();
  if (!term) return [];
  const json = await getJson(`/search/artist?q=${encodeURIComponent(term)}&limit=25`);
  if (!json) return null;
  return (json.data ?? []).map((a: any): ArtistHit => ({
    id: String(a.id),
    name: String(a.name),
    image: real(a.picture_medium),
  }));
}

export async function searchAlbums(q: string): Promise<AlbumHit[] | null> {
  const term = q.trim();
  if (!term) return [];
  const json = await getJson(`/search/album?q=${encodeURIComponent(term)}&limit=25`);
  if (!json) return null;
  return (json.data ?? []).map((a: any): AlbumHit => ({
    id: String(a.id),
    title: String(a.title),
    artist: String(a.artist?.name ?? ''),
    cover: real(a.cover_big),
    kind: a.record_type && a.record_type !== 'album' ? String(a.record_type) : undefined,
  }));
}
