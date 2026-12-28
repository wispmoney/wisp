import {vi} from 'vitest';

import {hideAmounts} from '../../src/utils/hidden-amounts';

const stored = new Map<string, string>();

vi.stubGlobal('localStorage', {
  getItem: (key: string) => stored.get(key) ?? null,
  setItem: (key: string, value: string) => void stored.set(key, value),
  removeItem: (key: string) => void stored.delete(key),
});

export {hideAmounts};
