import type {Session} from '@wisp/contracts';
import {differenceInMinutes, formatDistanceToNowStrict} from 'date-fns';

export function deviceState({isCurrent, lastSeenAt}: Session) {
  if (isCurrent) return 'This device';
  const seen = new Date(lastSeenAt);
  return differenceInMinutes(new Date(), seen) < 5
    ? 'Active now'
    : `Active ${formatDistanceToNowStrict(seen, {addSuffix: true})}`;
}
