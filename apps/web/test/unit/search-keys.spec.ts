import {afterEach, beforeEach, expect, test, vi} from 'vitest';

import {isSearchChord} from '@/features/quick-search/utils/search-keys';

const press = (pressed: Partial<KeyboardEvent>) =>
  isSearchChord({
    ctrlKey: true,
    metaKey: false,
    altKey: false,
    shiftKey: false,
    isComposing: false,
    ...pressed,
  } as KeyboardEvent);

beforeEach(() => vi.stubGlobal('navigator', {userAgent: 'Windows'}));
afterEach(() => vi.unstubAllGlobals());

test.each([
  ['a Latin keyboard', {key: 'k', code: 'KeyK'}],
  ['Caps Lock', {key: 'K', code: 'KeyK'}],
  ['Dvorak, where K is elsewhere', {key: 'k', code: 'KeyV'}],
  ['a Greek keyboard', {key: 'κ', code: 'KeyK'}],
  ['a Russian keyboard', {key: 'л', code: 'KeyK'}],
  ['a Hebrew keyboard', {key: 'ל', code: 'KeyK'}],
])('Ctrl and the K key search on %s', (_keyboard, pressed) => {
  expect(press(pressed)).toBe(true);
});

test.each([
  ['the key Dvorak has T on', {key: 't', code: 'KeyK'}],
  ['another Greek letter', {key: 'ξ', code: 'KeyJ'}],
  ['a K while text is being composed', {key: 'k', code: 'KeyK', isComposing: true}],
  ['a K with Shift', {key: 'K', code: 'KeyK', shiftKey: true}],
])('Ctrl and %s do not search', (_keys, pressed) => {
  expect(press(pressed)).toBe(false);
});
