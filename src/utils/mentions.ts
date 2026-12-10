// @-tagging people in a corner's messages and drops. The text keeps a plain "@handle" (so older
// versions of the app just show it); the message also stores the uids it tags, which the rules
// check are members of that corner. Handles are lowercase letters, digits and underscores.

export interface Person { uid: string; handle: string }

// Typing "@" or "@ab" at the end of the text (at the start, or after a space) is a mention in
// progress: what has been typed after the @, and where the @ is.
export function activeMention(text: string): { query: string; start: number } | null {
  const m = /(^|\s)@([a-z0-9_]{0,20})$/i.exec(text);
  return m ? { query: m[2].toLowerCase(), start: m.index + m[1].length } : null;
}

// Who to offer for what has been typed: handles that start with it first, then ones containing it.
export function suggestPeople(people: Person[], query: string): Person[] {
  const q = query.toLowerCase();
  const starts = people.filter(p => p.handle.startsWith(q));
  const has = people.filter(p => !p.handle.startsWith(q) && p.handle.includes(q));
  return [...starts, ...has];
}

// Swap the half-typed "@ab" for the full "@handle " (with a trailing space to keep typing).
export function insertMention(text: string, start: number, handle: string): string {
  return `${text.slice(0, start)}@${handle} `;
}

const word = /[A-Za-z0-9_]/;

export type Segment = { text: string; uid?: string };

// The text cut into plain runs and tags. A tag is "@handle" for one of `people`, standing on its
// own (not part of an email or a longer word).
export function splitMentions(text: string, people: Person[]): Segment[] {
  const byHandle = new Map(people.map(p => [p.handle.toLowerCase(), p.uid]));
  const out: Segment[] = [];
  let last = 0;
  const re = /@([A-Za-z0-9_]+)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    const uid = byHandle.get(m[1].toLowerCase());
    const before = m.index > 0 ? text[m.index - 1] : '';
    if (!uid || (before && word.test(before))) continue;
    if (m.index > last) out.push({ text: text.slice(last, m.index) });
    out.push({ text: m[0], uid });
    last = m.index + m[0].length;
  }
  if (last < text.length) out.push({ text: text.slice(last) });
  return out;
}

// Of the people picked while typing, the ones still tagged in the final text (taking an @name
// back out of the message takes the tag with it). Each uid once.
export function mentionedUids(text: string, picked: Person[]): string[] {
  const uids = splitMentions(text, picked).filter(s => s.uid).map(s => s.uid as string);
  return [...new Set(uids)];
}
