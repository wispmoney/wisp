import type {AnyRouter, ParsedLocation} from '@tanstack/react-router';
import type {Account} from '@wisp/contracts';
import {beforeEach, expect, it, vi} from 'vitest';

import {pageBefore, rememberPagesBefore} from '@/utils/page-before';
import {keepPageForLogin} from '@/utils/return-page';
import {forgetTabVisit, noteTabAccount} from '@/utils/tab-account';

type Move = {fromLocation: ParsedLocation; toLocation: ParsedLocation};

const FIRST = {id: 'first', isEmailVerified: true} as Account;
const SECOND = {id: 'second', isEmailVerified: true} as Account;

const place = (pathname: string, index: number, {key = `entry-${index}`, search = {}} = {}) =>
  ({pathname, search, state: {__TSR_key: key, __TSR_index: index}}) as ParsedLocation;
const TRENDS = place('/trends', 0, {search: {period: '2026-06'}});
const CATEGORY = place('/trends/categories/GROCERIES', 1);
const LOGIN = place('/login', 1, {key: 'entry-login'});
const FROM_TRENDS = {path: '/trends', search: {period: '2026-06'}};

const stored = new Map<string, string>();
let isFull: boolean;
let shown: Account | undefined;
let move: (event: Move) => void;

beforeEach(() => {
  stored.clear();
  isFull = false;
  shown = FIRST;
  vi.stubGlobal('sessionStorage', {
    getItem: (key: string) => stored.get(key) ?? null,
    setItem: (key: string, value: string) => {
      if (isFull) throw new DOMException('Full', 'QuotaExceededError');
      stored.set(key, value);
    },
    removeItem: (key: string) => stored.delete(key),
  });
  forgetTabVisit();
  const router = {
    subscribe: (_: string, listener: typeof move) => {
      move = listener;
      return () => {};
    },
  } as unknown as AnyRouter;
  rememberPagesBefore(router, () => shown?.id);
  return () => vi.unstubAllGlobals();
});

it.each([
  ['saved', false],
  ['in memory while the tab has no room to save it', true],
])(
  'the page before, %s, is known after a session ended to its own account and to no other',
  (_, full) => {
    isFull = full;
    move({fromLocation: TRENDS, toLocation: CATEGORY});
    expect(pageBefore(CATEGORY, FIRST.id)).toMatchObject(FROM_TRENDS);

    shown = undefined;
    move({fromLocation: CATEGORY, toLocation: LOGIN});
    expect(pageBefore(LOGIN, undefined)).toBeUndefined();
    expect(pageBefore(LOGIN, SECOND.id)).toBeUndefined();
    expect(pageBefore(LOGIN, FIRST.id)).toMatchObject(FROM_TRENDS);
  },
);

it.each([
  ['with room to save', false],
  ['without room to save', true],
])(
  'a tab %s notices another account, also after a session ended, and drops the page before',
  (_, full) => {
    isFull = full;
    expect(noteTabAccount(FIRST).isAnother).toBe(false);
    move({fromLocation: TRENDS, toLocation: CATEGORY});
    expect(noteTabAccount(FIRST).isAnother).toBe(false);
    expect(pageBefore(CATEGORY, FIRST.id)).toMatchObject(FROM_TRENDS);

    keepPageForLogin({href: '/trends'});
    expect(noteTabAccount(SECOND).isAnother).toBe(true);
    expect(pageBefore(CATEGORY, FIRST.id)).toBeUndefined();
    expect(noteTabAccount(SECOND).isAnother).toBe(false);
  },
);
