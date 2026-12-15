// Taste. Maker. personas: a flattering name for what someone's picks say about them, like a year-end
// listening summary. 25 of them; every one is a compliment. Each is scored from the picks and the highest
// wins; the runner-up shows as "also". Pure functions; the screen passes in what it already has.
import { Adventure, GENRE_FAMILIES, GameAlbum, TastePicks, totalPicks } from './tasteGame';

export interface Persona { id: string; name: string; pitch: string }

// A persona needs this many picks: fewer say too little about a person.
export const MIN_PICKS_FOR_PERSONA = 30;

const BEHAVIOUR = {
  omnivore: { id: 'omnivore', name: 'The Omnivore', pitch: 'No walls, no guilty pleasures. Every genre gets a fair hearing.' },
  loyalist: { id: 'loyalist', name: 'The Loyalist', pitch: 'When you love an artist, you go all the way. That is how real fans are made.' },
  timeTraveler: { id: 'time-traveler', name: 'The Time Traveler', pitch: 'You do not care what year it is, only whether it is good.' },
};
const ADVENTURE = {
  crowdReader: { id: 'crowd-reader', name: 'The Crowd Reader', pitch: 'You know exactly what makes a record land, and you trust it.' },
  connector: { id: 'connector', name: 'The Connector', pitch: 'Equally at home on the charts and in the crates.' },
  deepDiver: { id: 'deep-diver', name: 'The Deep Diver', pitch: 'You find it before everyone else does.' },
};
// Eras: [first year, last year] of the range a persona listens from.
const ERAS: { persona: Persona; from: number; to: number }[] = [
  { persona: { id: 'vintage-soul', name: 'The Vintage Soul', pitch: 'You can hear the room the record was cut in.' }, from: 0, to: 1969 },
  { persona: { id: 'classicist', name: 'The Classicist', pitch: 'The 70s and 80s never left, and the records still hold up.' }, from: 1970, to: 1989 },
  { persona: { id: 'nineties-keeper', name: 'The Nineties Keeper', pitch: 'Still has the CD wallet, and every disc still plays.' }, from: 1990, to: 1999 },
  { persona: { id: 'right-now-ear', name: 'The Right-Now Ear', pitch: 'Always on the new thing, never behind.' }, from: 2020, to: 3000 },
];
// One per genre family in tasteGame.ts, by the family's name.
export const GENRE_PERSONAS: Record<string, Persona> = {
  'Rock': { id: 'rock-romantic', name: 'The Rock Romantic', pitch: 'Big guitars, bigger feelings. You believe in a great chorus.' },
  'Indie': { id: 'indie-dreamer', name: 'The Indie Dreamer', pitch: 'You hear a great record in a small room and tell everyone.' },
  'Punk': { id: 'punk-heart', name: 'The Punk Heart', pitch: 'Fast, loud and sincere. You pick honesty over polish.' },
  'Hardcore': { id: 'hardcore-believer', name: 'The Hardcore Believer', pitch: 'You bring the energy, and you mean every word.' },
  'Metal': { id: 'riff-keeper', name: 'The Riff Keeper', pitch: 'You know a great riff when it lands, and you never forget it.' },
  'Pop': { id: 'hook-hunter', name: 'The Hook Hunter', pitch: 'You can spot a perfect pop song in the first four seconds.' },
  'Hip Hop': { id: 'rhythm-scholar', name: 'The Rhythm Scholar', pitch: 'Bars, breaks and beats. You listen closer than most people.' },
  'Soul & R&B': { id: 'groove-seeker', name: 'The Groove Seeker', pitch: 'If it moves you, it is right. You follow the feeling.' },
  'Jazz': { id: 'night-owl', name: 'The Night Owl', pitch: 'Late hours, deep listening. You hear what is between the notes.' },
  'Blues': { id: 'blues-walker', name: 'The Blues Walker', pitch: 'You know where it all started, and you still love the source.' },
  'Folk & Country': { id: 'porch-poet', name: 'The Porch Poet', pitch: 'Stories, steel strings and a melody that stays with you.' },
  'Electronic': { id: 'machine-dreamer', name: 'The Machine Dreamer', pitch: 'You hear whole worlds in a synth and a drum machine.' },
  'Experimental': { id: 'boundary-pusher', name: 'The Boundary Pusher', pitch: 'You love the record nobody else knows how to describe.' },
  'Reggae & World': { id: 'globetrotter', name: 'The Globetrotter', pitch: 'Your playlists have a passport.' },
  'Classical': { id: 'composers-friend', name: "The Composer's Friend", pitch: 'You listen for the arrangement, and it shows.' },
};

export const ALL_PERSONAS: Persona[] = [
  ...Object.values(BEHAVIOUR), ...Object.values(ADVENTURE), ...ERAS.map(e => e.persona), ...Object.values(GENRE_PERSONAS),
];

// A saved persona id back to its persona; unknown ids (from a newer or older app) give undefined.
export const personaById = (id?: string): Persona | undefined => (id ? ALL_PERSONAS.find(p => p.id === id) : undefined);

const SCENES_OF_ROCK = ['Indie', 'Punk', 'Hardcore', 'Metal', 'Blues'];
const clamp = (x: number, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, x));
// How often something won when it came up, pulled toward 0.5 when there is little evidence.
const PRIOR = 5;
const rate = (wins: number, appearances: number) => (wins + PRIOR * 0.5) / (appearances + PRIOR);

interface Tally { wins: number; appearances: number }
const add = (m: Map<string, Tally>, key: string, w: number, l: number) => {
  const t = m.get(key) ?? { wins: 0, appearances: 0 };
  t.wins += w; t.appearances += w + l;
  m.set(key, t);
};

export interface PersonaResult { persona: Persona; also?: Persona }

// null until there are enough picks.
export function personaFor<T extends GameAlbum>(catalog: T[], picks: TastePicks, adventure: Adventure<T> | null): PersonaResult | null {
  if (totalPicks(picks) < MIN_PICKS_FOR_PERSONA) return null;
  const byId = new Map(catalog.map(a => [a.id, a]));
  const families = new Map<string, Tally>();
  const decades = new Map<string, Tally>();
  const eraRanges = ERAS.map(() => ({ wins: 0, appearances: 0 }));
  const artists = new Map<string, number>();
  // Each album counted once, under the family of its first genre (the other tallies let an album sit in several).
  const primary = new Map<string, number>();
  let totalWins = 0;
  for (const [id, [, w, l]] of Object.entries(picks)) {
    const a = byId.get(id);
    if (!a || w + l === 0) continue;
    totalWins += w;
    const has = (name: string) => (a.genres ?? []).some(GENRE_FAMILIES.find(f => f.name === name)!.has);
    for (const f of GENRE_FAMILIES) {
      if (!(a.genres ?? []).some(f.has)) continue;
      // Rock is the big umbrella; an album from one of its own scenes counts for that scene, not for Rock.
      if (f.name === 'Rock' && SCENES_OF_ROCK.some(has)) continue;
      add(families, f.name, w, l);
    }
    const first = (a.genres ?? [])[0];
    const home = first ? GENRE_FAMILIES.find(f => f.has(first)) : undefined;
    if (home && w > 0) primary.set(home.name, (primary.get(home.name) ?? 0) + w);
    if (a.year) {
      add(decades, `${Math.floor(a.year / 10) * 10}s`, w, l);
      ERAS.forEach((e, i) => { if (a.year >= e.from && a.year <= e.to) { eraRanges[i].wins += w; eraRanges[i].appearances += w + l; } });
    }
    if (w > 0) artists.set(a.artist, (artists.get(a.artist) ?? 0) + w);
  }
  if (totalWins === 0) return null;

  const scored: { persona: Persona; score: number }[] = [];

  // A genre family you win with far more than you lose with, and that is a real part of your picks.
  for (const f of GENRE_FAMILIES) {
    const t = families.get(f.name);
    const persona = GENRE_PERSONAS[f.name];
    if (!t || !persona || t.appearances < 12 || t.wins / totalWins < 0.12) continue;
    scored.push({ persona, score: clamp((rate(t.wins, t.appearances) - 0.55) / 0.25) });
  }
  // An era you win with the same way (a little less weight, so a strong genre usually comes first).
  ERAS.forEach((e, i) => {
    const t = eraRanges[i];
    if (t.appearances < 12 || t.wins / totalWins < 0.2) return;
    scored.push({ persona: e.persona, score: 0.9 * clamp((rate(t.wins, t.appearances) - 0.58) / 0.22) });
  });
  // Five or more decades that all hold up.
  const strongDecades = [...decades.values()].filter(t => t.appearances >= 6 && t.wins / totalWins >= 0.12 && rate(t.wins, t.appearances) >= 0.5).length;
  scored.push({ persona: BEHAVIOUR.timeTraveler, score: strongDecades >= 5 ? 0.55 + 0.1 * Math.min(3, strongDecades - 5) : 0 });
  // Six or more genre families that are each a real part of your picks, and none that takes over.
  const shares = [...primary.values()].map(w => w / totalWins);
  const broad = shares.filter(x => x >= 0.08).length;
  scored.push({ persona: BEHAVIOUR.omnivore, score: broad >= 6 && Math.max(...shares) <= 0.35 ? 0.5 + 0.1 * Math.min(3, broad - 6) : 0 });
  // A few artists carry a big share of your picks.
  const byWins = [...artists.values()].sort((a, b) => b - a);
  const repeat = byWins.filter(w => w >= 2).length;
  const topShare = byWins.slice(0, 3).reduce((s, w) => s + w, 0) / totalWins;
  scored.push({ persona: BEHAVIOUR.loyalist, score: repeat >= 3 ? 0.9 * clamp((topShare - 0.25) / 0.4) : 0 });
  // Where you sit between the big names and the deep cuts (always something, so everyone gets a result).
  const pos = adventure?.position ?? 0.5;
  scored.push({ persona: ADVENTURE.deepDiver, score: pos >= 0.62 ? 0.35 + 1.5 * (pos - 0.62) : 0 });
  scored.push({ persona: ADVENTURE.crowdReader, score: pos <= 0.38 ? 0.35 + 1.5 * (0.38 - pos) : 0 });
  scored.push({ persona: ADVENTURE.connector, score: 0.3 + (pos > 0.45 && pos < 0.55 ? 0.15 : 0) });

  scored.sort((a, b) => b.score - a.score);
  const [first, second] = scored;
  return { persona: first.persona, also: second && second.score >= 0.4 ? second.persona : undefined };
}
