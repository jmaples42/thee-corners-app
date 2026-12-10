import type { ReleaseComment } from '../firebase/firestore';
import type { ProfileReview } from '../firebase/catalog';
import { reportKey } from '../firebase/reports';

// A person's two kinds of review in one list, newest first: comments on weekly releases and
// reviews of catalog albums.
export type TimelineItem =
  | { kind: 'comment'; key: string; at: number; comment: ReleaseComment }
  | { kind: 'album'; key: string; at: number; review: ProfileReview };

// `reported` (the keys from useReported) leaves out anything the viewer reported.
export function reviewTimeline(comments: ReleaseComment[], albumReviews: ProfileReview[], reported?: Set<string>): TimelineItem[] {
  return [
    ...comments.filter(c => !reported?.has(reportKey('release', c.releaseId, c.id)))
      .map(c => ({ kind: 'comment' as const, key: `c-${c.releaseId}-${c.id}`, at: c.createdAt, comment: c })),
    ...albumReviews.filter(r => !reported?.has(reportKey('album', r.albumId, r.id)))
      .map(r => ({ kind: 'album' as const, key: `a-${r.albumId}-${r.id}`, at: r.createdAt, review: r })),
  ].sort((a, b) => b.at - a.at);
}
