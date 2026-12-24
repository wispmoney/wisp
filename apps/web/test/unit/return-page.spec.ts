import {beforeEach, describe, expect, it, vi} from 'vitest';

import {isWispAddress, keepReturnPage, returnPageOf} from '@/utils/return-page';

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
    keepReturnPage({accountId: 'first', href: '/trends'});
    expect(returnPageOf('first')).toEqual({accountId: 'first', href: '/trends'});
    expect(returnPageOf('second')).toBeUndefined();
  });

  it('is unknown when what is stored is an address elsewhere or not readable', () => {
    keepReturnPage({accountId: 'first', href: '//evil.example'});
    expect(returnPageOf('first')).toBeUndefined();
    for (const key of stored.keys()) stored.set(key, '{');
    expect(returnPageOf('first')).toBeUndefined();
  });
});
