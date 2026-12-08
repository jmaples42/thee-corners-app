import { HANDLE_WORDS, BLOCKED_HANDLE_PAIRS } from '../data/handleWords';

// Suggested handles: two words from one themed list, joined with an underscore ("lonesome_tractor").
// Later a theme can be chosen from a signal the person gave us (e.g. their genres); for now it is
// picked at random.
export type HandleTheme = string;

const MAX_LEN = 20; // matches the username rule in firestore.rules
const BLOCKED = new Set(BLOCKED_HANDLE_PAIRS);

export const HANDLE_THEMES: HandleTheme[] = Object.keys(HANDLE_WORDS);

const pick = <T,>(list: T[], rng: () => number): T => list[Math.floor(rng() * list.length)];

export function generateHandle(opts: { theme?: HandleTheme; rng?: () => number } = {}): string {
  const rng = opts.rng ?? Math.random;
  const theme = opts.theme && HANDLE_WORDS[opts.theme] ? opts.theme : pick(HANDLE_THEMES, rng);
  const words = HANDLE_WORDS[theme];
  for (let i = 0; i < 100; i++) {
    const a = pick(words, rng);
    const b = pick(words, rng);
    if (a === b) continue;
    const handle = `${a}_${b}`;
    if (handle.length > MAX_LEN) continue;
    if (BLOCKED.has(`${a}|${b}`) || BLOCKED.has(`${b}|${a}`)) continue;
    return handle;
  }
  // Practically unreachable (most pairs fit); keeps the contract of always returning a valid handle.
  return 'lonesome_rider';
}
