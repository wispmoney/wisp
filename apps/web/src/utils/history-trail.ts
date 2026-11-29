import type {RouterHistory} from '@tanstack/react-router';

/** The path at each history entry this tab has shown since it loaded, by the entry's index. */
const trail = new Map<number, string>();

const indexOf = (history: RouterHistory) => history.location.state.__TSR_index;

/** Records the path of every entry the app shows, so a way back can find where it was opened from. */
export function trackHistoryTrail(history: RouterHistory) {
  const record = () => trail.set(indexOf(history), history.location.pathname);
  record();
  return history.subscribe(record);
}

/**
 * How many entries back the nearest earlier path that `matches` is, or null when no entry since the tab loaded
 * matches (an address opened directly, or a reload).
 */
export function stepsBackTo(history: RouterHistory, matches: (path: string) => boolean) {
  const index = indexOf(history);
  for (let earlier = index - 1; earlier >= 0; earlier--) {
    const path = trail.get(earlier);
    if (path === undefined) return null;
    if (matches(path)) return index - earlier;
  }
  return null;
}
