import {createMemoryHistory} from '@tanstack/react-router';
import {afterEach, beforeEach, expect, test, vi} from 'vitest';

import {followPageChanges, isPageChanging, oncePageLands} from '../../src/utils/page-changes';

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

function openPage() {
  const history = createMemoryHistory({initialEntries: ['/first', '/second'], initialIndex: 1});
  const {go} = history;
  let step = () => undefined as void;
  history.go = (by) => void (step = () => go(by));
  const state = {resolvedLocation: history.location} as never as Parameters<
    typeof followPageChanges
  >[0]['state'];
  let land = () => undefined as void;
  followPageChanges({
    history,
    state,
    subscribe: (_, listener) => {
      land = () => {
        Object.assign(state, {resolvedLocation: history.location});
        listener({} as never);
      };
      return () => undefined;
    },
  });
  return {history, step: () => step(), land: () => land()};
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
