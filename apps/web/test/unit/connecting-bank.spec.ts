import {beforeEach, expect, it, vi} from 'vitest';

import {connectingBank, keepConnectingBank, takeConnectingBank} from '@/utils/connecting-bank';

const stored = new Map<string, string>();
const CONNECTING = {
  bank: {name: 'Example Bank', country: 'NL'},
  from: {index: 3, href: '/trends', firstRun: false},
};

beforeEach(() => {
  stored.clear();
  vi.stubGlobal('sessionStorage', {
    getItem: (key: string) => stored.get(key) ?? null,
    setItem: (key: string, value: string) => stored.set(key, value),
    removeItem: (key: string) => stored.delete(key),
  });
  return () => vi.unstubAllGlobals();
});

it('the bank being connected is known to the account that started it, and to no other', () => {
  keepConnectingBank('first', CONNECTING);
  expect(connectingBank('second')).toBeNull();
  expect(connectingBank(undefined)).toBeNull();
  expect(connectingBank('first')).toEqual({
    ...CONNECTING,
    from: {...CONNECTING.from, index: null},
  });
  expect(takeConnectingBank('first')?.bank).toEqual(CONNECTING.bank);
  expect(connectingBank('first')).toBeNull();
});
