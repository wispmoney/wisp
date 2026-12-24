import {beforeEach, describe, expect, it, vi} from 'vitest';

import {
  forgetReturnPage,
  isWispAddress,
  keepFirstReturnPage,
  keepTabAccount,
  returnPageOf,
} from '@/utils/return-page';

const stored = new Map<string, string>();

beforeEach(() => {
  stored.clear();
  vi.stubGlobal('location', {origin: 'https://wisp.example.test'});
  vi.stubGlobal('sessionStorage', {
    getItem: (key: string) => stored.get(key) ?? null,
    setItem: (key: string, value: string) => stored.set(key, value),
    removeItem: (key: string) => stored.delete(key),
  });
  return () => vi.unstubAllGlobals();
});

describe('the page to return to after an expired login', () => {
  it.each(['/', '/transactions?search=coffee&transactionId=1', '/trends#chart'])(
    '%s is inside Wisp',
    (address) => expect(isWispAddress(address)).toBe(true),
  );

  it.each([
    'https://evil.example/steal',
    '//evil.example/steal',
    '/\\evil.example',
    '/\t/evil.example',
    '/.//evil.example',
    'javascript:alert(1)',
    'transactions',
    '',
  ])('%j is not inside Wisp', (address) => expect(isWispAddress(address)).toBe(false));

  it('is known to the account that was on it, and to no other', () => {
    keepTabAccount('first');
    keepFirstReturnPage({href: '/trends'});
    expect(returnPageOf('first')).toEqual({accountId: 'first', href: '/trends'});
    expect(returnPageOf('second')).toBeUndefined();
  });

  it('stays the page the session ended on, whatever opens before the next login', () => {
    keepTabAccount('first');
    keepFirstReturnPage({href: '/trends'});
    keepFirstReturnPage({href: '/upcoming'});
    expect(returnPageOf('first')?.href).toBe('/trends');
  });

  it('is unknown in a tab without a login, and after logging out', () => {
    keepFirstReturnPage({href: '/trends'});
    expect(returnPageOf('first')).toBeUndefined();
    keepTabAccount('first');
    forgetReturnPage();
    keepFirstReturnPage({href: '/trends'});
    expect(stored.size).toBe(0);
  });

  it('is unknown when what is stored is an address elsewhere or not readable', () => {
    keepTabAccount('first');
    keepFirstReturnPage({href: '//evil.example'});
    expect(returnPageOf('first')).toBeUndefined();
    for (const key of stored.keys()) stored.set(key, '{');
    expect(returnPageOf('first')).toBeUndefined();
  });
});
