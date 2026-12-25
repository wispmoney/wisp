import type {BankConnectionAspsp} from '@wisp/contracts';

import {addDataSheet, expect, test} from '../../fixtures';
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
    const picker = addDataSheet(page).root;
    await expect(picker.getByRole('heading', {name: 'Connect a bank'})).toBeVisible();
    await animationsSettled(picker);
    await expectNoHorizontalOverflow(page);
    const bounds = await picker.boundingBox();
    expect(bounds!.y).toBeGreaterThanOrEqual(0);
    expect(bounds!.y + bounds!.height).toBeLessThanOrEqual(viewport.height);
    await picker.getByRole('option', {name: 'Example Bank', exact: true}).click();
    const confirm = picker.getByRole('button', {name: 'Continue to Example Bank'});
    await wheelIntoView(page, confirm);
    await expect(confirm).toBeInViewport({ratio: 1});
    await expect(confirm).toBeEnabled();
    await page.keyboard.press('Escape');
    await expect(picker.getByRole('option', {name: 'Example Bank', exact: true})).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(picker).toBeHidden();
    await expect(connect).toBeFocused();
  });
}
