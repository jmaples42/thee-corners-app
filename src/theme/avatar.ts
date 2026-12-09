// Generated avatars: two big letters set like an element symbol ("Lt" for lonesome_tractor), or an
// emoji the person picks, with no tile behind them. Everyone gets one without doing anything (the
// color comes from a hash of their uid). A photo can later go in the same Avatar slot (see
// PublicProfile.avatar) without changing anything that displays one.
// `bg` is the color the letters are drawn in (it is also the swatch in the picker). The old tile
// had `fg` on top of it; nothing reads `fg` any more. Letters sit straight on the bone background,
// so each color has to hold up there: ochre and sand were darkened for that.
export interface AvatarColor { key: string; bg: string; fg: string }

export const AVATAR_COLORS: AvatarColor[] = [
  { key: 'rose', bg: '#a82a5a', fg: '#f1e9cf' },
  { key: 'olive', bg: '#5b6a33', fg: '#f1e9cf' },
  { key: 'ochre', bg: '#a9610f', fg: '#f1e9cf' },
  { key: 'ink', bg: '#1a120e', fg: '#f1e9cf' },
  { key: 'sky', bg: '#3f6f8a', fg: '#f1e9cf' },
  { key: 'plum', bg: '#5a3a63', fg: '#f1e9cf' },
  { key: 'clay', bg: '#b5532f', fg: '#f1e9cf' },
  { key: 'sand', bg: '#8c7a45', fg: '#f1e9cf' },
];

// The two letters of an avatar, from the handle: first letter of each of the first two words
// ("lonesome_tractor" -> "Lt"), or the first two letters of a single word ("jonee" -> "Jo").
// Words that start with a digit don't count as words ("jonee_92" -> "Jo").
export function avatarSymbol(name: string): string {
  const clean = name.replace(/^@/, '').toLowerCase();
  const words = clean.split(/[^a-z0-9]+/).filter(w => /^[a-z]/.test(w));
  if (words.length >= 2) return words[0][0].toUpperCase() + words[1][0];
  const one = (words[0] ?? clean.replace(/[^a-z0-9]/g, '')).slice(0, 2);
  if (!one) return '?';
  return one[0].toUpperCase() + one.slice(1);
}

export function avatarColorFor(uid: string, key?: string): AvatarColor {
  const picked = key && AVATAR_COLORS.find(c => c.key === key);
  if (picked) return picked;
  let h = 5381;
  for (let i = 0; i < uid.length; i++) h = ((h << 5) + h + uid.charCodeAt(i)) | 0;
  return AVATAR_COLORS[Math.abs(h) % AVATAR_COLORS.length];
}

// Emoji offered when choosing an avatar. Kept to music and mood so a corner reads like a room of
// people, not a keyboard.
export const AVATAR_EMOJI = ['🎸', '🥁', '🎹', '🎷', '🎺', '🎻', '🎤', '🎧', '📼', '💿', '🌙', '🔥', '🫀', '🐘', '🌵', '🌊', '⚡', '🍄'];
