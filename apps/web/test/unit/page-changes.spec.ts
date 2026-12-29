import {createMemoryHistory} from '@tanstack/react-router';
import {afterEach, beforeEach, expect, test, vi} from 'vitest';

import {
  followPageChanges,
  isPageChanging,
  oncePageLands,
  tellPageLanded,
} from '../../src/utils/page-changes';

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

test('a step back counts as a page change from the call until the page it leads to is shown', () => {
  const {history, step, land} = openPage();
  expect(isPageChanging()).toBe(false);
  history.go(-1);
  expect(isPageChanging()).toBe(true);
  const act = vi.fn();
  oncePageLands(act);
  step();
  expect(history.location.pathname).toBe('/first');
  vi.runAllTimers();
  expect(isPageChanging()).toBe(true);
  expect(act.mock.calls).toHaveLength(0);
  land();
  expect(isPageChanging()).toBe(false);
  expect(act.mock.calls).toHaveLength(1);
});

test('a step back that never comes stops counting after a second', () => {
  const {history} = openPage();
  history.go(-1);
  const act = vi.fn();
  oncePageLands(act);
  vi.advanceTimersByTime(999);
  expect(isPageChanging()).toBe(true);
  vi.advanceTimersByTime(1);
  expect(isPageChanging()).toBe(false);
  expect(act.mock.calls).toHaveLength(1);
});

test('a second step back asked for while the first is under way does not make the wait longer', () => {
  const {history} = openPage();
  history.go(-1);
  vi.advanceTimersByTime(900);
  history.go(-1);
  vi.advanceTimersByTime(99);
  expect(isPageChanging()).toBe(true);
  vi.advanceTimersByTime(1);
  expect(isPageChanging()).toBe(false);
});

test('an act that was taken back does not run once the page has changed', () => {
  const {history, step, land} = openPage();
  history.go(-1);
  const act = vi.fn();
  const takeBack = oncePageLands(act);
  takeBack();
  step();
  land();
  expect(act.mock.calls).toHaveLength(0);
});
