import {createMemoryHistory} from '@tanstack/react-router';
import {afterEach, beforeEach, expect, test, vi} from 'vitest';

import {followPageChanges, pageLanded, tellPageLanded} from '../../src/utils/page-changes';

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

function openPage() {
  const history = createMemoryHistory({initialEntries: ['/first', '/second'], initialIndex: 1});
  const {go} = history;
  let step = () => undefined as void;
  history.go = (by) => void (step = () => go(by));
  let resolvedLocation = history.location;
  followPageChanges({history, state: () => ({resolvedLocation}) as never});
  const land = () => {
    resolvedLocation = history.location;
    tellPageLanded();
  };
  return {history, step: () => step(), land};
}

async function askedNow() {
  const landed = vi.fn();
  void pageLanded().then(landed);
  await vi.advanceTimersByTimeAsync(0);
  return landed;
}

test('a step back counts as a page change from the call until the page it leads to is shown', async () => {
  const {history, step, land} = openPage();
  expect(await askedNow()).toHaveBeenCalledOnce();
  history.go(-1);
  const landed = await askedNow();
  step();
  expect(history.location.pathname).toBe('/first');
  await vi.runAllTimersAsync();
  expect(landed).not.toHaveBeenCalled();
  land();
  await vi.advanceTimersByTimeAsync(0);
  expect(landed).toHaveBeenCalledOnce();
  expect(await askedNow()).toHaveBeenCalledOnce();
});

test('a step back that never comes stops counting after a second', async () => {
  const {history} = openPage();
  history.go(-1);
  const landed = await askedNow();
  await vi.advanceTimersByTimeAsync(999);
  expect(landed).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(1);
  expect(landed).toHaveBeenCalledOnce();
});

test('a second step back asked for while the first is under way does not make the wait longer', async () => {
  const {history} = openPage();
  history.go(-1);
  await vi.advanceTimersByTimeAsync(900);
  history.go(-1);
  const landed = await askedNow();
  await vi.advanceTimersByTimeAsync(99);
  expect(landed).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(1);
  expect(landed).toHaveBeenCalledOnce();
});
