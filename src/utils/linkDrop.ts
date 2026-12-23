import { parseYouTubeId } from './youtube';

// Music links: which service a link is from, what to call it before its real name arrives, and finding
// one in a chat message so it can be dropped like a link from the composer. Pure functions (the lookup
// of a link's real name is linkMetaFor in linkMeta.ts).

// The same names as LinkMeta's source (firebase/firestore.ts), kept here so this file stands alone.
export type LinkSource = 'spotify' | 'apple' | 'bandcamp' | 'youtube' | 'soundcloud' | 'corners' | 'other';

export function detectSource(url: string): LinkSource {
  if (url.includes('spotify.com')) return 'spotify';
  if (url.includes('music.apple.com') || url.includes('itunes.apple.com')) return 'apple';
  if (url.includes('bandcamp.com')) return 'bandcamp';
  if (url.includes('youtube.com') || url.includes('youtu.be')) return 'youtube';
  if (url.includes('soundcloud.com')) return 'soundcloud';
  return 'other';
}

export function parseTitle(url: string): string {
  // Placeholder until the lookup returns (and the fallback if it fails): never a bare id.
  const sp = url.match(/open\.spotify\.com\/(?:intl-[a-z]+\/)?(track|album|playlist|episode|show|artist)\//);
  if (sp) return `Spotify ${sp[1]}`;
  if (/music\.apple\.com/.test(url)) return 'Apple Music';
  if (/youtu\.?be/.test(url)) return 'YouTube video';
  try {
    const u = new URL(url);
    const parts = u.pathname.split('/').filter(Boolean);
    return parts.length > 0
      ? parts[parts.length - 1].replace(/-/g, ' ').replace(/\b\w/g, c => c.toUpperCase())
      : u.hostname;
  } catch {
    return url;
  }
}

const URL_RE = /https?:\/\/[^\s<>"]+/gi;
// Punctuation that ends a sentence rather than the link ("listen to this: https://…!").
const trimTail = (u: string) => u.replace(/[)\].,!?;:'"]+$/, '');

// The first link in a message that's music from a service Corners plays (YouTube videos, Spotify, Apple
// Music, Bandcamp, SoundCloud), and what's left of the message without it. Null when there's none:
// other links (an article, a ticket page) stay ordinary messages.
export function findMusicLink(text: string): { url: string; source: LinkSource; rest: string } | null {
  for (const m of text.matchAll(URL_RE)) {
    const url = trimTail(m[0]);
    const source = detectSource(url);
    if (source === 'other') continue;
    if (source === 'youtube' && !parseYouTubeId(url)) continue;
    const rest = (text.slice(0, m.index) + text.slice((m.index ?? 0) + url.length))
      .replace(/[ \t]+/g, ' ')
      .replace(/\s*\n\s*/g, '\n')
      .trim();
    return { url, source, rest };
  }
  return null;
}
