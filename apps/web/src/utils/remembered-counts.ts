/** Saved while the app was last loaded: how many rows each section held, so loading can draw as many. */
const PREFIX = 'wisp-row-counts:';

/** Numbers only: never an amount, a name or an id, since they outlive the data they came from. */
export type RowCounts = Record<string, number>;

export function readRowCounts<T extends RowCounts>(page: string, first: T): T {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(PREFIX + page) ?? 'null');
    if (typeof saved !== 'object' || saved === null) return first;
    const counts = Object.entries(saved).filter(
      ([key, value]) => key in first && Number.isSafeInteger(value) && value >= 0,
    );
    return {...first, ...Object.fromEntries(counts)};
  } catch {
    return first;
  }
}

export function rememberRowCounts(page: string, counts: RowCounts) {
  try {
    localStorage.setItem(PREFIX + page, JSON.stringify({...readSaved(page), ...counts}));
  } catch {
    // Without storage, loading draws the first visit's rows again.
  }
}

export function forgetRowCounts() {
  try {
    Object.keys(localStorage)
      .filter((key) => key.startsWith(PREFIX))
      .forEach((key) => localStorage.removeItem(key));
  } catch {
    // A browser that blocks storage holds no counts to forget.
  }
}

function readSaved(page: string): object {
  const saved: unknown = JSON.parse(localStorage.getItem(PREFIX + page) ?? 'null');
  return typeof saved === 'object' && saved !== null ? saved : {};
}
