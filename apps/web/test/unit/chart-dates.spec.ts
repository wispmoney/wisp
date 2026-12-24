import {expect, test} from 'vitest';

import {chartDates, dateShift, datesToTry} from '../../src/components/charts/chart-dates';

const LINE = 16;
const GAP = LINE / 2;

const datesFor = (plot: number, labels: number[]) => {
  const tried = datesToTry(labels.length, 5).map((index) => labels[index]);
  return chartDates({plot, line: LINE, labels: tried}, labels.length, 5);
};

const drawn = (plot: number, labels: number[], shown: number[]) =>
  shown.map((index) => {
    const day = labels.length === 1 ? plot : (plot * index) / (labels.length - 1);
    const left = day - dateShift(index, labels.length) * labels[index];
    return {left, right: left + labels[index]};
  });

test('a month of any length shows the first and last day and as many between as keep a clear gap, at every width and text size', () => {
  for (const plot of [180, 262, 330, 600, 960])
    for (const width of [30, 45, 62])
      for (let days = 1; days <= 31; days += 1) {
        const labels = Array.from({length: days}, (_, index) => (index < 9 ? width : width + 8));
        const shown = datesFor(plot, labels);
        const where = `${days} days, ${plot}px, ${width}px labels`;
        expect(shown[shown.length - 1], where).toBe(days - 1);
        expect(shown.length, where).toBeLessThanOrEqual(6);
        expect(datesToTry(days, 5), where).toEqual(expect.arrayContaining(shown));
        const dates = drawn(plot, labels, shown);
        dates.slice(1).forEach(({left}, index) => {
          expect(left - dates[index].right, where).toBeGreaterThanOrEqual(GAP);
        });
        if (days > 1 && labels[0] + labels[days - 1] + GAP <= plot) expect(shown[0], where).toBe(0);
      }
});

test('the days shown are spread over the month, fewer where the labels are wider', () => {
  const month = (width: number) => Array.from({length: 31}, () => width);
  expect(datesFor(600, month(40))).toEqual([0, 6, 12, 18, 24, 30]);
  expect(datesFor(262, month(60))).toEqual([0, 15, 30]);
  expect(datesFor(100, month(60))).toEqual([30]);
});
