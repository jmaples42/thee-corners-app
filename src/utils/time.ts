const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

// A message's time the way a chat shows it (in the reader's own time zone):
//   today        2:18 PM
//   yesterday    Yesterday 2:18 PM
//   this year    Dec 9, 2:18 PM
//   before       Dec 9, 2025, 2:18 PM
export function messageTime(ts: number, now: number = Date.now()): string {
  const d = new Date(ts);
  const n = new Date(now);
  const h = d.getHours();
  const clock = `${h % 12 || 12}:${String(d.getMinutes()).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
  const dayStart = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const daysAgo = Math.round((dayStart(n) - dayStart(d)) / 86400000);
  // A clock a little ahead of the server's counts as today, not as the future.
  if (daysAgo <= 0) return clock;
  if (daysAgo === 1) return `Yesterday ${clock}`;
  const date = `${MONTHS[d.getMonth()]} ${d.getDate()}`;
  return d.getFullYear() === n.getFullYear() ? `${date}, ${clock}` : `${date}, ${d.getFullYear()}, ${clock}`;
}
