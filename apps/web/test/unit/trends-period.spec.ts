import {defaultParseSearch} from '@tanstack/react-router';
import {expect, test} from 'vitest';

import {
  comparedName,
  comparisonOf,
  datedInSentence,
  nameWithoutYear,
  phoneName,
  shownPeriod,
} from '../../src/features/banking/utils/shown-period';
import {trendsSearchSchema} from '../../src/features/trends/types/trends-search';

const TODAY = {today: '2026-11-18', startDay: 1};
const open = (address: string, calendar = TODAY) =>
  shownPeriod(trendsSearchSchema.parse(defaultParseSearch(address)), calendar);

test.each([
  ['', '2026-11-01', '2026-11-30', 'November 2026'],
  ['?period=2026-10-01', '2026-10-01', '2026-10-31', 'October 2026'],
  ['?interval=week&period=2026-11-12', '2026-11-09', '2026-11-15', '9 – 15 Nov'],
  ['?interval=quarter&period=2026-07-01', '2026-07-01', '2026-09-30', '1 Jul – 30 Sep'],
  ['?interval=year&period=2025-01-01', '2025-01-01', '2025-12-31', '2025'],
  ['?interval=custom&period=2026-10-05&to=2026-10-19', '2026-10-05', '2026-10-19', '5 – 19 Oct'],
])('the address "%s" shows its period', (address, start, end, name) => {
  expect(open(address)).toMatchObject({start, end, name});
});

test.each([
  ['the old form of a month', '?period=2026-10'],
  ['the old form of a year', '?period=2025'],
  ['a day that does not exist', '?period=2026-02-31'],
  ['a period that has not started', '?interval=quarter&period=2027-01-01'],
  ['a range without its last day', '?interval=custom&period=2026-10-05'],
  ['a range that ends before it starts', '?interval=custom&period=2026-10-05&to=2026-10-01'],
])('%s opens this month', (_, address) => {
  expect(open(address)).toMatchObject({start: '2026-11-01', interval: 'month'});
});

test('months follow the day the owner’s month starts on', () => {
  expect(open('', {...TODAY, startDay: 25})).toMatchObject({
    start: '2026-10-25',
    end: '2026-11-24',
    name: '25 Oct – 24 Nov',
  });
});

test('a month beside its year is named without one, also with own month days across two years', () => {
  expect(nameWithoutYear(open('?period=2025-12-01'))).toBe('December');
  const own = open('?period=2025-12-25', {...TODAY, startDay: 25});
  expect(own.name).toBe('25 Dec 2025 – 24 Jan 2026');
  expect(nameWithoutYear(own)).toBe('25 Dec – 24 Jan');
});

test.each([
  ['?period=2026-10-01', 'Oct 2026'],
  ['?interval=custom&period=2025-12-25&to=2026-01-24', '25 Dec – 24 Jan 2026'],
  ['?interval=custom&period=2024-09-28&to=2025-09-26', '28 Sep – 26 Sep 2025'],
  ['?interval=custom&period=2024-09-28&to=2025-09-27', "28 Sep '24 – 27 Sep '25"],
  ['?interval=custom&period=2024-09-28&to=2026-02-01', "28 Sep '24 – 1 Feb '26"],
])('on a phone, "%s" is called %s', (address, name) => {
  expect(phoneName(open(address))).toBe(name);
});

test('a comparison a period doesn’t have becomes the first it has', () => {
  expect(comparisonOf('lastYear', open('?interval=year&period=2025-01-01'))).toBe('usual');
  expect(comparisonOf(undefined, open('?interval=custom&period=2026-10-05&to=2026-10-19'))).toBe(
    'previous',
  );
  const quarter = open('?interval=quarter&period=2026-07-01');
  expect(comparisonOf('lastYear', quarter)).toBe('lastYear');
  expect(comparedName(quarter, 'lastYear', TODAY)).toBe('1 Jul – 30 Sep 2025');
  expect(comparedName(open(''), 'previous', TODAY)).toBe('October');
});

test.each([
  ['2026-11-12', 1, ' in November'],
  ['2025-11-12', 1, ' in November 2025'],
  ['2026-11-12', 25, ', 25 Oct – 24 Nov'],
  ['2025-11-12', 25, ', 25 Oct – 24 Nov 2025'],
])(
  'an amount from the month of %s, with months that start on day %i, is said to be%s',
  (period, startDay, words) => {
    const today = '2026-11-20';
    expect(datedInSentence(shownPeriod({period}, {today, startDay}), today)).toBe(words);
  },
);
