import {readStorage, writeStorage} from '@/utils/storage';

const KEY = 'wisp-known-sizes';
export const IN_SETUP = 'account.isInSetup';
export const LOW_WEEKS = 'upcoming.lowWeeks';

type KnownSizes = Record<string, number>;

export function readKnownSizes(): KnownSizes {
  try {
    const saved: unknown = JSON.parse(readStorage('local', KEY) ?? '{}');
    return typeof saved === 'object' && saved !== null ? (saved as KnownSizes) : {};
  } catch {
    return {};
  }
}

export function saveKnownSize(list: string, size: number) {
  const sizes = readKnownSizes();
  if (sizes[list] === size) return;
  writeStorage('local', KEY, JSON.stringify({...sizes, [list]: size}));
}

export function clearKnownSizes() {
  writeStorage('local', KEY, null);
}
