// https://html.spec.whatwg.org/multipage/webstorage.html: reading a storage area or writing to it may throw.
export function writeStorage(area: 'local' | 'session', key: string, value: string | null) {
  try {
    const storage = area === 'local' ? localStorage : sessionStorage;
    if (value === null) storage.removeItem(key);
    else storage.setItem(key, value);
  } catch {
    return;
  }
}
