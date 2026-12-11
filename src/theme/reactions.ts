import { Colors } from './colors';

// The four reactions used everywhere in Corners: the card suits. Stored as these characters in a
// post's, drop's or review's `reactions` map ({ '♥': [uid, …] }).
export const REACTIONS = ['♠', '♦', '♥', '♣'];

// The ones reactions used before the suits. Old posts still carry them (and the rules still accept
// them from phones that haven't updated), but they aren't shown or offered any more.
export const LEGACY_REACTIONS = ['🔥', '🫀', '🌙', '🐘'];

const RED = '#b3261e';
// Hearts and diamonds red, spades and clubs ink, like a deck.
export const suitColor = (r: string) => (r === '♥' || r === '♦' ? RED : Colors.cream);

export const SUIT_NAMES: Record<string, string> = { '♠': 'spade', '♦': 'diamond', '♥': 'heart', '♣': 'club' };
// The chip behind a reaction you've made: a light rose wash (the old dark fill hid the black suits).
export const REACTION_ACTIVE_BG = '#f3dde1';
