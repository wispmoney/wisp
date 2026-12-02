import type {Page} from '@playwright/test';

import {createAccount} from '../../data/account.data';
import {createOperatorStats} from '../../data/operator.data';
import {expect, test} from '../../fixtures';
import {fulfillJson} from '../../utils/api-mocks';
import {expectNoHorizontalOverflow} from '../../utils/layout';

test.use({storageState: {cookies: [], origins: []}, timezoneId: 'Europe/Amsterdam'});

function mockApi(page: Page, url: string, body: unknown, status = 200) {
  return page.route(url, (route) =>
    ['fetch', 'xhr'].includes(route.request().resourceType())
      ? fulfillJson(route, body, status)
      : route.continue(),
  );
}

async function signInAsOperator(page: Page) {
  await mockApi(page, '**/health', {status: 'ok'});
  await mockApi(page, '**/accounts/me', createAccount({isOperator: true, twoStepEnabled: true}));
}

for (const width of [1280, 390]) {
  for (const colorScheme of ['light', 'dark'] as const) {
    test.describe(`at ${width}px in ${colorScheme}`, () => {
      test.use({viewport: {width, height: 900}, colorScheme});

      test('shows the operator the three charts, each with its kill-criteria line, and the counts by source', async ({
        page,
      }) => {
        await signInAsOperator(page);
        await mockApi(page, '**/operator/stats', createOperatorStats());
        await page.goto('/stats');
        await expect(page.locator('html')).toContainClass(colorScheme);
        await expect(page.getByRole('heading', {name: 'Stats', level: 1})).toBeVisible();

        const charts = [
          {
            name: /^Sign-ups per week and accounts activated so far for All sources/,
            line: 'Bar: 50',
          },
          {name: /^Back in week 4 per source/, line: 'Bar: 10%'},
          {name: /^Returning per source/, line: 'Bar: 10'},
        ];
        for (const {name, line} of charts) {
          const chart = page.getByRole('img', {name});
          await expect(chart.locator('.kill-line')).toHaveCount(1);
          await expect(chart).toContainText(line);
        }
        const week4 = page.getByRole('img', {name: /^Back in week 4 per source/});
        await expect(week4).toContainText('20% · 3 of 15');
        await expect(week4).toContainText('a-very-long-refer…');

        const table = page.getByRole('table');
        await expect(table.getByRole('row').nth(1)).toHaveText(
          ['All sources', '54', '28', '3 of 15', '5'].join(''),
        );
        await expect(table.getByRole('row')).toHaveCount(5);

        await page.getByRole('combobox', {name: 'Source'}).click();
        await page.getByRole('option', {name: 'newsletter'}).click();
        await expect(
          page.getByRole('img', {
            name: /^Sign-ups per week and accounts activated so far for newsletter/,
          }),
        ).toBeVisible();
        await expectNoHorizontalOverflow(page);
      });
    });
  }
}

test('tells an operator without two-step login to turn it on', async ({page}) => {
  await signInAsOperator(page);
  await mockApi(
    page,
    '**/operator/stats',
    {
      statusCode: 403,
      error: 'Forbidden',
      message: 'Turn on two-step login in Settings › Security to open the stats page.',
      code: 'operator_two_step_off',
    },
    403,
  );
  await page.goto('/stats');

  await expect(page.getByRole('heading', {name: 'Turn on two-step login'})).toBeVisible();
  await expect(page.getByRole('link', {name: 'Open Security'})).toHaveAttribute(
    'href',
    '/settings/security',
  );
});
