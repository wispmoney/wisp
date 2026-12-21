type StorageArea = 'local' | 'session';

const areaOf = (area: StorageArea) => (area === 'local' ? localStorage : sessionStorage);

// https://html.spec.whatwg.org/multipage/webstorage.html: reading a storage area or writing to it may throw.
export function readStorage(area: StorageArea, key: string, unreadable: string | null = null) {
  try {
    return areaOf(area).getItem(key);
  } catch {
    return unreadable;
  }
}

export function writeStorage(area: StorageArea, key: string, value: string | null) {
  try {
    const storage = areaOf(area);
    if (value === null) storage.removeItem(key);
    else storage.setItem(key, value);
    return true;
  } catch {
    return false;
  }
}
