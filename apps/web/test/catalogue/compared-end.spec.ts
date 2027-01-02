import {expect, test} from '@playwright/test';

import {openCatalogue} from '../utils/catalogue';
import {line} from '../utils/report-catalogue';

for (const width of [390, 1440])
  test(`at ${width}px a whole period’s amount shows beside its line, and not where the place beside it is taken`, async ({
    page,
  }) => {
    await page.setViewportSize({width, height: 900});
    await openCatalogue(page, {sections: ['line-chart']});
    for (const {state, amount, shown} of [
      {state: 'Early in a month, compared to its end', amount: '€2,460 by 31 Oct', shown: true},
      {
        state: 'Late in a month, with the longest amount',
        amount: '€9,900,000 by 31 Oct',
        shown: false,
      },
    ])
      await expect(line(page, state).getByText(amount, {exact: true}), state).toBeVisible({
        visible: shown,
      });
  });
