import {
  type ErrorResponse,
  type NotCountedRequest,
  type NotCountedResult,
  OPERATOR_ERROR_MESSAGES,
  type OperatorChange,
  type OperatorChanges,
  type OperatorControlSettings,
  type OperatorControlSettingsUpdate,
  type OperatorErrorCode,
  type OperatorStats,
  type SupportBanner,
} from '@wisp/contracts';

import {createOperatorSettings, createOperatorStats} from '../../data/operator.data';
import {expect, test} from '../../fixtures';
import {fulfillJson, mockApi, stackSetting} from '../../utils/api-mocks';
import {
  atLargeText,
  boxOf,
  brokenAmounts,
  expectNoHorizontalOverflow,
  expectTheme,
  storeTheme,
} from '../../utils/layout';
import {signInAsOperator} from '../../utils/operator';

test.use({timezoneId: 'Europe/Amsterdam'});

for (const width of [1440, 1280, 390, 320]) {
  for (const theme of ['light', 'dark'] as const) {
    test.describe(`at ${width}px in ${theme}`, () => {
      test.use({viewport: {width, height: 900}});

      test('shows the operator both charts and the counts by source', async ({
        page,
        freshAccount: _account,
      }) => {
        await signInAsOperator(page);
        await mockApi<OperatorStats>(page, '**/operator/stats', createOperatorStats());
        await storeTheme(page, theme);
        await page.goto('/stats');
        await expectTheme(page, theme);
        await expect(page.getByRole('heading', {name: 'Stats', level: 1})).toBeVisible();

        await expect(
          page.getByRole('img', {
            name: /^Sign-ups per week and accounts activated so far for All sources/,
          }),
        ).toBeVisible();
        const returning = page.getByRole('img', {name: /^Returning per source/});
        await expect(returning).toContainText('a-very-long-refer…');

        const table = page.getByRole('table', {name: 'Counts by source'});
        await expect(table.getByRole('row').nth(1)).toHaveText(
          ['All sources', '54', '28', '5'].join(''),
        );
        await expect(table.getByRole('row')).toHaveCount(5);

        await page.getByRole('combobox', {name: 'Source'}).click();
        await page.getByRole('option', {name: 'newsletter'}).click();
        const newsletter = page.getByRole('img', {
          name: /^Sign-ups per week and accounts activated so far for newsletter/,
        });
        await expect(newsletter.locator('svg.recharts-surface')).toHaveCSS('cursor', 'crosshair');
        await page.mouse.move(0, 0);
        await expect(page.locator('.recharts-tooltip-wrapper .numeric:visible')).toHaveCount(0);

        await expect(page.getByText('of the $100.00 credit from 1 Nov to 30 Nov')).toBeVisible();
        await expect(
          page.getByRole('meter', {name: 'AI spend against the credit'}),
        ).toHaveAttribute('aria-valuetext', '$23.40 of $100.00');
        await expect(page.getByRole('table', {name: 'AI spend by use'})).toContainText(
          'Categorizing812$18.90',
        );
        await expect(page.getByText('1 call used a model without a list price')).toBeVisible();
        const requested = page
          .getByRole('table', {name: 'Tell us your bank requests'})
          .getByRole('row')
          .nth(1);
        await expect(requested).toHaveText(
          'Example Cooperative Savings Bank of the Northern ProvincesBE, NL321',
        );
        expect((await boxOf(requested.getByRole('cell').first())).width).toBeGreaterThan(120);
        await expect(page.getByRole('table', {name: 'Saved layouts'})).toContainText(
          'Example Bank22',
        );
        await expect(page.getByRole('table', {name: 'Missed built-in layouts'})).toContainText(
          'ING4314 Oct 2026',
        );
        const speed = page.getByRole('table', {name: 'Speed per page'});
        await expect(speed.getByRole('row').nth(1)).toHaveText(
          '/1,840 ms120 samples96 ms88 samples0.04120 samples410 ms120 samples',
        );
        await expect(speed.getByRole('row').nth(2)).toContainText('No samples');
        await expect(page.getByRole('textbox', {name: 'Support banner text'})).toHaveValue('');
        await expect(page.getByRole('spinbutton', {name: 'Sign-ups a day'})).toHaveValue('100');
        await expect(page.getByText('No changes yet.')).toBeVisible();
        await expectNoHorizontalOverflow(page);
      });
    });
  }
}

for (const width of [1440, 320]) {
  test(`at ${width}px with 150% text, the stats keep their amounts whole and fit the screen`, async ({
    page,
    freshAccount: _account,
  }) => {
    await page.setViewportSize({width, height: 900});
    await signInAsOperator(page);
    await mockApi<OperatorStats>(page, '**/operator/stats', createOperatorStats());
    await page.goto('/stats');
    await expect(page.getByRole('table', {name: 'Counts by source'})).toBeVisible();
    await atLargeText(page, async () => {
      expect(await brokenAmounts(page), '150% text').toEqual([]);
      await expectNoHorizontalOverflow(page);
    });
  });
}

test('shows the Returning chart with a scale before any account has returned', async ({
  page,
  freshAccount: _account,
}) => {
  await signInAsOperator(page);
  const stats = createOperatorStats();
  await mockApi<OperatorStats>(page, '**/operator/stats', {
    ...stats,
    total: {...stats.total, returning: 0},
    sources: stats.sources.map((source) => ({...source, returning: 0})),
  });
  await page.goto('/stats');

  const returning = page.getByRole('img', {name: /^Returning per source/});
  await expect(returning).toBeVisible();
  await expect(returning).toContainText('4');
});

test('tells an operator without two-factor authentication to turn it on', async ({
  page,
  freshAccount: _account,
}) => {
  await signInAsOperator(page);
  await mockApi<ErrorResponse<OperatorErrorCode>>(
    page,
    '**/operator/stats',
    {
      statusCode: 403,
      message: OPERATOR_ERROR_MESSAGES.operator_two_factor_off,
      code: 'operator_two_factor_off',
    },
    403,
  );
  await page.goto('/stats');

  await expect(page.getByRole('heading', {name: 'Two-factor authentication is off'})).toBeVisible();
  await expect(
    page.getByText('Turn it on in Settings › Security to open the stats page.'),
  ).toBeVisible();
  await expect(page.getByRole('link', {name: 'Open Security'})).toHaveAttribute(
    'href',
    '/settings/security',
  );
});

test('the operator sets the support banner and sees it on Help, with the change logged', async ({
  page,
  freshAccount: _account,
}) => {
  await signInAsOperator(page);
  await mockApi<OperatorStats>(page, '**/operator/stats', createOperatorStats());
  let settings: OperatorControlSettings = createOperatorSettings();
  const changes: OperatorChange[] = [];
  await stackSetting(page, '**/operator/settings', async (route) => {
    if (route.request().method() === 'PATCH') {
      const update = route.request().postDataJSON() as OperatorControlSettingsUpdate;
      settings = {...settings, ...update};
      changes.unshift({
        control: 'support_banner',
        value: update.supportBanner ?? '',
        operator: 'user@example.com',
        at: '2026-10-15T09:30:00.000Z',
      });
    }
    return fulfillJson<OperatorControlSettings>(route, settings);
  });
  await stackSetting(page, '**/operator/changes', (route) =>
    fulfillJson<OperatorChanges>(route, {changes}),
  );
  await stackSetting(page, '**/support-banner', (route) =>
    fulfillJson<SupportBanner>(route, {
      text: settings.supportBanner === '' ? null : settings.supportBanner,
    }),
  );
  const banner = 'Imports are slow today. Your data is safe.';

  await page.goto('/stats');
  await page.getByRole('textbox', {name: 'Support banner text'}).fill(banner);
  await page.getByRole('button', {name: 'Save banner'}).click();
  await expect(page.getByText('Banner saved.')).toBeVisible();
  const log = page.getByRole('list', {name: 'Latest changes'});
  await expect(log).toContainText(`Support banner ${banner}`);
  await expect(log).toContainText('15 Oct 2026, 11:30 by user@example.com');

  await page.goto('/help');
  await expect(page.getByRole('main').getByRole('status')).toHaveText(banner);
});

test('the not-counted control says only whether the email matched an account', async ({
  page,
  freshAccount: _account,
}) => {
  await signInAsOperator(page);
  await mockApi<OperatorStats>(page, '**/operator/stats', createOperatorStats());
  const requests: NotCountedRequest[] = [];
  await stackSetting(page, '**/operator/not-counted', (route) => {
    const body = route.request().postDataJSON() as NotCountedRequest;
    requests.push(body);
    return fulfillJson<NotCountedResult>(route, {matched: body.email === 'test@example.com'});
  });

  await page.goto('/stats');
  const email = page.getByRole('textbox', {name: 'Account email'});
  await email.fill(' test@example.com ');
  await page.getByRole('button', {name: 'Leave out of counts'}).click();
  await expect(page.getByText('Left out of the counts.')).toBeVisible();
  await page.getByRole('button', {name: 'Count again'}).click();
  await expect(page.getByText('Counted again.')).toBeVisible();

  await email.fill('someone@example.com');
  await page.getByRole('button', {name: 'Leave out of counts'}).click();
  await expect(page.getByText('No account has this email.')).toBeVisible();
  expect(requests).toEqual([
    {email: 'test@example.com', notCounted: true},
    {email: 'test@example.com', notCounted: false},
    {email: 'someone@example.com', notCounted: true},
  ]);
});

test('Settings links the stats page for the operator only', async ({
  page,
  freshAccount: _account,
}) => {
  await signInAsOperator(page);
  await page.goto('/settings');
  const nav = page.getByRole('navigation', {name: 'Settings sections'});
  await expect(
    nav.getByRole('list', {name: 'Operator'}).getByRole('link', {name: 'Stats'}),
  ).toHaveAttribute('href', '/stats');

  await page.unroute('**/accounts/me');
  await page.reload();
  await expect(nav.getByRole('link', {name: /^Profile/})).toBeVisible();
  await expect(nav.getByRole('link', {name: 'Stats'})).toHaveCount(0);
});
