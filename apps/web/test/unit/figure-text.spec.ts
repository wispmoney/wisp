import {readFileSync} from 'node:fs';
import {expect, test} from 'vitest';

import {WIDTH, longestOf, measured, smallCents} from '../../src/utils/figure-text';

test('a figure is measured by its length, currency letters, separators and smaller cents', () => {
  expect(measured({text: '-SEK 1,234.50', cents: 2})).toEqual({
    '--figure-length': 13,
    '--figure-letters': 3,
    '--figure-marks': 3,
    '--figure-cents': 2,
  });
  expect(measured({text: '€965'})).toMatchObject({
    '--figure-letters': 0,
    '--figure-marks': 0,
    '--figure-cents': 0,
  });
});

test('the longest of several figures is the one that takes the most room, where separators take little', () => {
  const texts = (...all: string[]) => longestOf(all.map((text) => ({text}))).text;
  expect(texts('€965.00', '€1,040.10', '€12.00')).toBe('€1,040.10');
  expect(texts('€1,111,111', 'SEK 111111')).toBe('SEK 111111');
  expect(longestOf([])).toEqual({text: ''});
});

test('an amount’s smaller cents are as many as its currency has', () => {
  expect(smallCents(1234.5, 'EUR')).toEqual({text: '€1,234.50', cents: 2});
  expect(smallCents(1234, 'JPY')).toMatchObject({cents: 0});
});

test('the widths that pick the longest figure are the ones the styles fit it with', () => {
  const css = readFileSync('src/index.css', 'utf8');
  const width = (rule: RegExp) => Number(css.match(rule)?.[1]);
  expect(WIDTH).toEqual({
    digit: width(/var\(--figure-digit, ([\d.]+)\)/),
    mark: width(/var\(--figure-mark, ([\d.]+)\)/),
    letter: width(/var\(--figure-letters\) \* ([\d.]+)/),
    centsScale: width(/--cents-scale: ([\d.]+);/),
  });
});
