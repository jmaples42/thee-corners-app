import { LinkMeta } from '../firebase/firestore';
import { decodeEntities, parseYouTubeId, youtubeThumbnail, fetchYouTubeOEmbed } from './youtube';
import { parseTitle } from './linkDrop';

export interface FetchedMeta {
  title: string;
  thumbnail?: string;
  // Bandcamp only
  embed?: { type: 'album' | 'track'; id: number };
}

// What a pasted link is called, so a post says "FMB: Cosmic Desert Jams (Vol. I)" instead of the
// last path segment of the URL. All of them are keyless: Spotify and SoundCloud publish oEmbed
// endpoints; Apple Music and Bandcamp have none, so their pages' Open Graph tags are read instead.
// (YouTube is handled in utils/youtube.ts.)
const cache = new Map<string, Promise<FetchedMeta | null>>();

async function getJson(url: string): Promise<any | null> {
  try {
    const res = await fetch(url);
    return res.ok ? await res.json() : null;
  } catch {
    return null;
  }
}

function ogTag(html: string, prop: string): string | undefined {
  const re = new RegExp(`<meta[^>]+property=["']og:${prop}["'][^>]*content=["']([^"']*)["']`, 'i');
  const alt = new RegExp(`<meta[^>]+content=["']([^"']*)["'][^>]*property=["']og:${prop}["']`, 'i');
  const m = html.match(re) ?? html.match(alt);
  return m ? decodeEntities(m[1]) : undefined;
}

// Both sites word a title "Title by Artist"; a drop reads "Artist - Title", the way a record is named.
const artistFirst = (t: string, by: string) => {
  const i = t.lastIndexOf(by);
  return i > 0 && i + by.length < t.length ? `${t.slice(i + by.length)} - ${t.slice(0, i)}` : t;
};
// Apple Music's page title is "Revolver by The Beatles on Apple Music"; the tail is just the service's name.
export const appleTitle = (t: string) => artistFirst(t.replace(/\s+on Apple Music$/i, '').trim(), ' by ');
// Bandcamp's is "The Ascension, by Sufjan Stevens".
export const bandcampTitle = (t: string) => artistFirst(t.trim(), ', by ');
// The page's own record of what it is: {"item_type":"a"|"t","item_id":123}, in a meta tag.
export function bandcampEmbed(html: string): FetchedMeta['embed'] {
  const m = html.match(/bc-page-properties[^>]*content=["']([^"']*)["']/i);
  if (!m) return undefined;
  const props = decodeEntities(m[1]);
  const type = props.match(/"item_type"\s*:\s*"([at])"/);
  const id = props.match(/"item_id"\s*:\s*(\d+)/);
  return type && id ? { type: type[1] === 'a' ? 'album' : 'track', id: Number(id[1]) } : undefined;
}
// Its share picture is a wide 1200x630 banner; the same address with a size in it gives the square cover.
export const appleArt = (img?: string) => (img ? img.replace(/\/\d+x\d+[a-z-]*\d*\.(jpg|png|webp)$/i, '/600x600bb.jpg') : undefined);

async function load(url: string, source: LinkMeta['source']): Promise<FetchedMeta | null> {
  if (source === 'spotify') {
    const d = await getJson(`https://open.spotify.com/oembed?url=${encodeURIComponent(url)}`);
    return d?.title ? { title: String(d.title), thumbnail: d.thumbnail_url || undefined } : null;
  }
  if (source === 'soundcloud') {
    const d = await getJson(`https://soundcloud.com/oembed?format=json&url=${encodeURIComponent(url)}`);
    return d?.title ? { title: String(d.title), thumbnail: d.thumbnail_url || undefined } : null;
  }
  if (source === 'apple') {
    try {
      const res = await fetch(url);
      if (!res.ok) return null;
      const html = await res.text();
      const title = ogTag(html, 'title');
      return title ? { title: appleTitle(title), thumbnail: appleArt(ogTag(html, 'image')) } : null;
    } catch {
      return null;
    }
  }
  if (source === 'bandcamp') {
    try {
      const res = await fetch(url);
      if (!res.ok) return null;
      const html = await res.text();
      const title = ogTag(html, 'title');
      return title ? { title: bandcampTitle(title), thumbnail: ogTag(html, 'image'), embed: bandcampEmbed(html) } : null;
    } catch {
      return null;
    }
  }
  return null;
}

export function fetchLinkMeta(url: string, source: LinkMeta['source']): Promise<FetchedMeta | null> {
  let hit = cache.get(url);
  if (!hit) {
    hit = load(url, source);
    cache.set(url, hit);
    // A failed lookup shouldn't stick for the rest of the session.
    hit.then(r => { if (!r) cache.delete(url); });
  }
  return hit;
}

// Posts made before this existed carry a URL-derived title and no art.
export function needsLinkMeta(meta: LinkMeta): boolean {
  // Bandcamp drops also need the player's id (older ones don't have it).
  if (meta.source === 'bandcamp') return !meta.thumbnail || !meta.embed;
  return (meta.source === 'spotify' || meta.source === 'apple' || meta.source === 'soundcloud') && !meta.thumbnail;
}

const within = <T,>(p: Promise<T>, ms: number, fallback: T) =>
  Promise.race([p, new Promise<T>(resolve => setTimeout(() => resolve(fallback), ms))]);

// What the drop's card shows: the real title and art when the service answers in time, a placeholder
// otherwise (the card looks the rest up itself later; see PostCard).
export async function linkMetaFor(url: string, source: LinkMeta['source'], ms = 3500): Promise<LinkMeta> {
  if (source === 'youtube') {
    const id = parseYouTubeId(url);
    const base: LinkMeta = { source, title: parseTitle(url), url, ...(id ? { thumbnail: youtubeThumbnail(id) } : {}) };
    const info = id ? await within(fetchYouTubeOEmbed(id), ms, null) : null;
    return info ? { ...base, title: info.title || base.title, ...(info.channel ? { channel: info.channel } : {}) } : base;
  }
  const base: LinkMeta = { source, title: parseTitle(url), url };
  const info = await within(fetchLinkMeta(url, source), ms, null);
  return info
    ? { ...base, title: info.title, ...(info.thumbnail ? { thumbnail: info.thumbnail } : {}), ...(info.embed ? { embed: info.embed } : {}) }
    : base;
}
