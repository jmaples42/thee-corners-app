import type { ReleaseComment } from '../firebase/firestore';
import type { ProfileReview } from '../firebase/catalog';

// A person's two kinds of review in one list, newest first: comments on weekly releases and
// reviews of catalog albums.
export type TimelineItem =
  | { kind: 'comment'; key: string; at: number; comment: ReleaseComment }
  | { kind: 'album'; key: string; at: number; review: ProfileReview };

export function reviewTimeline(comments: ReleaseComment[], albumReviews: ProfileReview[]): TimelineItem[] {
  return [
    ...comments.map(c => ({ kind: 'comment' as const, key: `c-${c.releaseId}-${c.id}`, at: c.createdAt, comment: c })),
    ...albumReviews.map(r => ({ kind: 'album' as const, key: `a-${r.albumId}-${r.id}`, at: r.createdAt, review: r })),
  ].sort((a, b) => b.at - a.at);
}
