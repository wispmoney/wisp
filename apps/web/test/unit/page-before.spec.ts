import type {ParsedLocation} from '@tanstack/react-router';
import {beforeEach, expect, it, vi} from 'vitest';

import {forgetPagesBefore, pageBefore, rememberPagesBefore} from '@/utils/page-before';

type Move = {fromLocation: ParsedLocation; toLocation: ParsedLocation};
type Router = Parameters<typeof rememberPagesBefore>[0];

const place = (pathname: string, index: number, search = {}) =>
  ({pathname, search, state: {__TSR_key: `entry-${index}`, __TSR_index: index}}) as ParsedLocation;

const full = () => {
  throw new DOMException('Full', 'QuotaExceededError');
};

beforeEach(() => {
  vi.stubGlobal('sessionStorage', {getItem: () => null, setItem: full, removeItem: () => {}});
  return () => vi.unstubAllGlobals();
});

it('the page before is known for as long as the page lives when the tab has no room to save it, until it is forgotten', () => {
  let move!: (event: Move) => void;
  const subscribe = ((_: string, listener: typeof move) => {
    move = listener;
    return () => {};
  }) as unknown as Router['subscribe'];
  rememberPagesBefore({subscribe, options: {context: {isAuthenticated: true}}});

  const trends = place('/trends', 0, {period: '2026-06'});
  const category = place('/trends/categories/GROCERIES', 1);
  move({fromLocation: trends, toLocation: category});
  expect(pageBefore(category)).toMatchObject({path: '/trends', search: {period: '2026-06'}});

  forgetPagesBefore();
  expect(pageBefore(category)).toBeUndefined();
});
