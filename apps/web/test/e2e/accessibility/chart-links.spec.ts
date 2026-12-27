import type {Page} from '@playwright/test';

import {mockSyntheticHome} from '../../data/home-history.data';
import {API_URL, expect, test} from '../../fixtures';
import {loseConnection} from '../../utils/api-mocks';
import {boxOf, expectLoaded} from '../../utils/layout';

test.use({
  storageState: {cookies: [], origins: []},
  timezoneId: 'Europe/Amsterdam',
  viewport: {width: 1024, height: 1200},
});

const CHARTS = [
  {
    name: "a month of a category's chart",
    address: '/trends/categories/GROCERIES',
    frame: (page: Page) =>
      page.getByRole('list', {name: /^Spent per month/}).getByRole('link', {name: /^July/}),
    across: 0.5,
    opens: /[?&]period=2026-07/,
  },
];

for (const {name, address, frame, across, opens} of CHARTS)
  test(`${name} stays where it is when dragged with a mouse, and opens by a click or in a new tab`, async ({
    page,
    context,
  }) => {
    await loseConnection(context, `${API_URL}/**`);
    await mockSyntheticHome(page);
    await page.addInitScript(() =>
      addEventListener('dragstart', ({defaultPrevented}) => {
        if (!defaultPrevented) document.documentElement.dataset.dragged = '';
      }),
    );
    await page.goto(address);
    await expectLoaded(page);
    const box = await boxOf(frame(page));
    const at = {x: box.x + box.width * across, y: box.y + box.height / 2};

    await page.mouse.move(at.x, at.y);
    await page.mouse.down();
    await page.mouse.move(at.x - 6, at.y + 20, {steps: 8});
    await page.mouse.up();
    await expect(page.locator('html')).not.toHaveAttribute('data-dragged');

    const popup = context.waitForEvent('page');
    await page.mouse.click(at.x, at.y, {button: 'middle'});
    await expect(await popup).toHaveURL(opens);
    await expect(page).toHaveURL(address);

    await page.mouse.down();
    await page.mouse.move(at.x + 3, at.y + 3);
    await page.mouse.up();
    await expect(page).toHaveURL(opens);
  });
