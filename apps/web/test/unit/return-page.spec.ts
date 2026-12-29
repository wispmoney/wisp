import {beforeEach, describe, expect, it, vi} from 'vitest';

import {
  forgetReturnPage,
  isWispAddress,
  keepPageForLogin,
  keepTabAccount,
  returnAddressOf,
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
    keepPageForLogin({href: '/trends'});
    expect(returnAddressOf('first')).toBe('/trends');
    expect(returnAddressOf('second')).toBeUndefined();
  });

  it('stays the page the session ended on, whatever opens before the next login', () => {
    keepTabAccount('first');
    keepPageForLogin({href: '/trends'});
    keepPageForLogin({href: '/upcoming'});
    expect(returnAddressOf('first')).toBe('/trends');
  });

  it('is unknown in a tab without a login, and after logging out', () => {
    keepPageForLogin({href: '/trends'});
    expect(returnAddressOf('first')).toBeUndefined();
    keepTabAccount('first');
    keepPageForLogin({href: '/settings/data'});
    forgetReturnPage();
    keepPageForLogin({href: '/trends'});
    expect(stored.size).toBe(0);
  });

  it('is the Settings page a signed-out tab asked for last, whoever logs in', () => {
    for (const href of ['/settings/data', '/settings/login?form=change-password'])
      keepPageForLogin({href});
    expect(returnAddressOf('first')).toBe('/settings/login');
    keepPageForLogin({href: '/trends'});
    expect(stored.size).toBe(0);
  });

  it('is, for someone else, the Settings page alone, without what was open on it, until a page outside Settings opens', () => {
    keepTabAccount('first');
    for (const href of ['/settings/integrations?form=new-token', '/settings/integrations'])
      keepPageForLogin({href});
    expect(returnAddressOf('first')).toBe('/settings/integrations?form=new-token');
    expect(returnAddressOf('second')).toBe('/settings/integrations');
    keepPageForLogin({href: '/settings/data'});
    expect(returnAddressOf('first')).toBe('/settings/data');
    keepPageForLogin({href: '/'});
    expect(returnAddressOf('first')).toBe('/settings/integrations?form=new-token');
    expect(returnAddressOf('second')).toBeUndefined();
  });

  it('is unknown when what is stored is an address elsewhere or not readable', () => {
    keepTabAccount('first');
    keepPageForLogin({href: '//evil.example'});
    expect(returnAddressOf('first')).toBeUndefined();
    for (const key of stored.keys()) stored.set(key, '{');
    expect(returnAddressOf('first')).toBeUndefined();
  });
});
