import {expect, test} from '@playwright/test';

import {openCatalogue} from '../utils/catalogue';
import {boxOf} from '../utils/layout';
import {bars, slider} from '../utils/report-catalogue';

test('a month with two payments is named once, whichever of them is chosen', async ({page}) => {
  await openCatalogue(page, {sections: ['period-bars']});
  const part = bars(page, 'Payments, two in one month');
  const names = part.locator('[data-chart-labels] > *, [data-chart-pin]').filter({visible: true});
  for (const key of ['Home', 'ArrowRight', 'End']) {
    await slider(part).press(key);
    await expect(names.filter({hasText: 'Aug'})).toHaveCount(1);
    await expect(names.filter({hasText: 'Oct'})).toHaveCount(1);
  }
});

test('a nearly empty month with missing days still shows its stripes', async ({page}) => {
  await openCatalogue(page, {sections: ['period-bars']});
  const striped = bars(page, 'A nearly empty month with missing days').locator(
    '[data-bar="partly-covered"] > rect',
  );
  expect((await boxOf(striped)).height).toBeGreaterThan(4);
});
