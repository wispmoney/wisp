import type {BankConnectionAspsp} from '@wisp/contracts';

import {addDataPage, expect, test} from '../../fixtures';
import {mockApi} from '../../utils/api-mocks';
import {animationsSettled, expectNoHorizontalOverflow, wheelIntoView} from '../../utils/layout';

test.beforeEach(async ({page, freshAccount: _account}) => {
  await mockApi<BankConnectionAspsp[]>(page, '**/bank-connections/aspsps', [
    {name: 'Example Bank', country: 'NL'},
  ]);
});

for (const viewport of [
  {width: 320, height: 568},
  {width: 568, height: 320},
]) {
  test(`bank selection and its continuation are reachable at ${viewport.width}×${viewport.height}`, async ({
    page,
  }) => {
    await page.setViewportSize(viewport);
    await page.goto('/accounts');
    const connect = page.getByRole('main').getByRole('button', {name: 'Connect a bank'});
    await connect.click();
    const picker = addDataPage(page).root;
    await expect(picker.getByRole('heading', {name: 'Find your bank'})).toBeVisible();
    await animationsSettled(picker);
    await expectNoHorizontalOverflow(page);
    await picker.getByRole('option', {name: 'Example Bank'}).click();
    const confirm = picker.getByRole('button', {name: 'Continue to Example Bank'});
    await wheelIntoView(page, confirm);
    await expect(confirm).toBeInViewport({ratio: 1});
    await picker.getByRole('button', {name: 'Close', exact: true}).click();
    await expect(picker).toBeHidden();
    await expect(connect).toBeFocused();
  });
}
