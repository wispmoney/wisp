import {expect, test} from '@playwright/test';

import {openCatalogue} from '../utils/catalogue';
import {line} from '../utils/report-catalogue';

const GAPS = [
  {
    state: 'A day alone between gaps',
    days: 9,
    gaps: [
      [1, 4],
      [4, 7],
    ],
  },
  {
    state: 'One known day, the rest missing',
    days: 6,
    gaps: [
      [0, 3],
      [3, 5],
    ],
  },
];

for (const {state, days, gaps} of GAPS)
  test(`hatching starts on the last known day and ends on the next: ${state}`, async ({page}) => {
    await openCatalogue(page, {sections: ['line-chart']});
    const drawn = await line(page, state).evaluate((element) => {
      const plot = element.querySelector('[role="slider"]')!.getBoundingClientRect();
      return [...element.querySelectorAll('[data-chart-missing]')].map((one) => {
        const {left, right} = one.getBoundingClientRect();
        return [left, right].map((edge) => (edge - plot.left) / plot.width);
      });
    });
    const onDays = drawn.map((gap) => gap.map((share) => Math.round(share * (days - 1) * 10) / 10));
    expect(onDays).toEqual(gaps);
  });
