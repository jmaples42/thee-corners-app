// Generated avatars: a colored tile with an initial, or an emoji the person picks. Everyone gets
// one without doing anything (the color comes from a hash of their uid). A photo can later go in
// the same Avatar slot (see PublicProfile.avatar) without changing anything that displays one.
export interface AvatarColor { key: string; bg: string; fg: string }

export const AVATAR_COLORS: AvatarColor[] = [
  { key: 'rose', bg: '#a82a5a', fg: '#f1e9cf' },
  { key: 'olive', bg: '#5b6a33', fg: '#f1e9cf' },
  { key: 'ochre', bg: '#c4761a', fg: '#1a120e' },
  { key: 'ink', bg: '#1a120e', fg: '#f1e9cf' },
  { key: 'sky', bg: '#3f6f8a', fg: '#f1e9cf' },
  { key: 'plum', bg: '#5a3a63', fg: '#f1e9cf' },
  { key: 'clay', bg: '#b5532f', fg: '#f1e9cf' },
  { key: 'sand', bg: '#d8c99a', fg: '#1a120e' },
];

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
