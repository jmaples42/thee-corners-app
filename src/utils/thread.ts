// How a Corner's messages are laid out: a reply sits directly under the message it answers, at the time
// that message was made (so a 5pm reply to a 3pm drop is under the 3pm drop, not at the bottom), the way
// replies read in a group chat or a comment thread. Pure, so it can be tested.
export interface Threadable { id: string; createdAt: number; replyToId?: string }

export interface ThreadRow<T> {
  message: T;
  // True for a reply shown under the message it answers; false for a message that starts a thread (including a
  // reply whose original is gone or hidden from you, which has nothing to sit under).
  reply: boolean;
  // The message at the top of this thread.
  rootId: string;
}

// `newestFirst` is how the list arrives (and how the inverted chat list wants it back). Out comes the same
// list with each thread kept together: the replies, newest first, then the message they answer, so on
// screen the original is on top and its replies run down from it, oldest first.
// A reply to a reply stays in the same thread (replies are one level deep).
export function threadRows<T extends Threadable>(newestFirst: T[]): ThreadRow<T>[] {
  const byId = new Map(newestFirst.map(m => [m.id, m]));
  const rootOf = (m: T): T => {
    let cur = m;
    const seen = new Set([m.id]);
    while (cur.replyToId) {
      const parent = byId.get(cur.replyToId);
      if (!parent || seen.has(parent.id)) break;
      seen.add(parent.id);
      cur = parent;
    }
    return cur;
  };
  const replies = new Map<string, T[]>();
  const roots: T[] = [];
  for (const m of newestFirst) {
    const root = rootOf(m);
    if (root === m) roots.push(m);
    else replies.set(root.id, [...(replies.get(root.id) ?? []), m]);
  }
  const rows: ThreadRow<T>[] = [];
  for (const root of roots) {
    const under = (replies.get(root.id) ?? []).slice().sort((a, b) => b.createdAt - a.createdAt);
    for (const r of under) rows.push({ message: r, reply: true, rootId: root.id });
    rows.push({ message: root, reply: false, rootId: root.id });
  }
  // Replies that only point at each other have no message at the top; show them rather than lose them.
  const shown = new Set(rows.map(r => r.message.id));
  for (const m of newestFirst) if (!shown.has(m.id)) rows.push({ message: m, reply: false, rootId: m.id });
  return rows;
}
