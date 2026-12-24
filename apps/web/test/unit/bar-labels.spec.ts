import {expect, test} from 'vitest';

import {barLabels} from '../../src/components/charts/bar-labels';

const LINE = 18;
const GAP = LINE / 3;

test('labels under bars never touch or leave the plot, and the last bar always has one', () => {
  for (const plot of [180, 262, 330, 600, 960])
    for (const width of [18, 40, 68])
      for (const count of [1, 2, 6, 12, 24, 26]) {
        const labels = Array.from({length: count}, (_, index) => width + (index % 3) * 4);
        const placed = barLabels({plot, labels, line: LINE});
        const where = `${count} bars, ${plot}px, ${width}px labels`;
        expect(placed[placed.length - 1].index, where).toBe(count - 1);
        placed.forEach(({index, left}, i) => {
          expect(left, where).toBeGreaterThanOrEqual(0);
          expect(left + labels[index], where).toBeLessThanOrEqual(plot);
          const before = placed[i - 1];
          if (before)
            expect(left - before.left - labels[before.index], where).toBeGreaterThanOrEqual(GAP);
        });
      }
});

test('every bar has its label while they all fit, and evenly spaced ones do when they do not', () => {
  const twelve = Array.from({length: 12}, () => 30);
  const indexes = (plot: number) =>
    barLabels({plot, labels: twelve, line: LINE}).map(({index}) => index);
  expect(indexes(600)).toEqual(twelve.map((_, index) => index));
  expect(indexes(280)).toEqual([1, 3, 5, 7, 9, 11]);
  expect(indexes(180)).toEqual([2, 5, 8, 11]);
});
