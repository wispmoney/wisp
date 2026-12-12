const KEY = 'wisp-known-sizes';

type KnownSizes = Record<string, number>;

/** How many rows each list last had on this device, and nothing about them, so its loading state can have as many. */
export function readKnownSizes(): KnownSizes {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(KEY) ?? '{}');
    return typeof saved === 'object' && saved !== null ? (saved as KnownSizes) : {};
  } catch {
    return {};
  }
}

export function saveKnownSize(list: string, size: number) {
  const sizes = readKnownSizes();
  if (sizes[list] === size) return;
  try {
    localStorage.setItem(KEY, JSON.stringify({...sizes, [list]: size}));
  } catch {
    // Without storage every first load looks like the first one.
  }
}

export function clearKnownSizes() {
  try {
    localStorage.removeItem(KEY);
  } catch {
    // Storage may be disabled.
  }
}
