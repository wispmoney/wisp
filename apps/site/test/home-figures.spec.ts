import {expect, test} from '@playwright/test';

import {FIGURES_DAY, homeFigures} from '../src/home-figures';

test('the figures on the homepage are those of the example account on their fixed day', () => {
  expect(FIGURES_DAY).toBe('2027-01-18');
  const {sorted, month, bills, billsTotal} = homeFigures();
  expect(sorted).toEqual([
    {name: 'Lidl', category: 'GROCERIES', date: '2027-01-18', cents: 34_72},
    {name: 'Netflix', category: 'ENTERTAINMENT', date: '2027-01-01', cents: 15_99},
    {name: 'Uber', category: 'TRANSPORTATION', date: '2027-01-17', cents: 11_40},
    {name: 'IKEA', category: 'HOME_IMPROVEMENT', date: '2026-12-02', cents: 189_00},
    {name: 'Booking.com', category: 'TRAVEL', date: '2026-07-03', cents: 246_00},
  ]);

  expect({spent: month.spent, aboveUsual: month.aboveUsual}).toEqual({
    spent: 2_154_99,
    aboveUsual: 108_78,
  });
  expect(month.rises).toEqual([
    {category: 'EATING_OUT', spent: 241_45, usual: 149_23, more: 92_22},
    {category: 'GROCERIES', spent: 276_73, usual: 224_64, more: 52_09},
  ]);
  expect(month.dearer).toEqual({name: 'Netflix', since: '2027-01-01', cents: 15_99, more: 2_00});
  expect(month.days).toHaveLength(31);
  expect([1, 18, 19].map((day) => month.days[day - 1])).toEqual([
    {date: '2027-01-01', spent: 22_39, usual: 56_64},
    {date: '2027-01-18', spent: 2_154_99, usual: 2_046_21},
    {date: '2027-01-19', spent: null, usual: 2_105_69},
  ]);

  expect(bills.map(({name, date}) => `${date} ${name}`)).toEqual([
    '2027-01-20 Spotify',
    '2027-01-24 Clean Rivers Fund',
    '2027-02-01 Netflix',
    '2027-02-02 Linden Court Homes',
    '2027-02-03 Brightline Internet',
    '2027-02-08 Basic-Fit',
    '2027-02-10 Disney+',
    '2027-02-12 Greenfield Energy',
    '2027-02-15 Kestrel Insurance',
    '2027-02-16 Luma Mobile',
  ]);
  expect(billsTotal).toBe(1_377_81);
});
