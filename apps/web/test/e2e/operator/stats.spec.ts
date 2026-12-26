import type {Page} from '@playwright/test';
import {
  type ErrorResponse,
  type NotCountedRequest,
  type NotCountedResult,
  OPERATOR_ERROR_MESSAGES,
  type OperatorBanks,
  type OperatorChange,
  type OperatorChanges,
  type OperatorControlSettings,
  type OperatorControlSettingsUpdate,
  type OperatorErrorCode,
  type OperatorStats,
  type SupportBanner,
} from '@wisp/contracts';

import {
  createOperatorBanks,
  createOperatorSettings,
  createOperatorStats,
} from '../../data/operator.data';
import {expect, test} from '../../fixtures';
import {fulfillError, fulfillJson, mockApi, stackSetting} from '../../utils/api-mocks';
import {outlineFaults} from '../../utils/focus';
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

const weekly = (page: Page, source = 'All sources') =>
  page.getByRole('slider', {
    name: `Sign-ups per week and accounts activated so far for ${source}`,
    exact: true,
  });

async function openStats(page: Page, stats: OperatorStats = createOperatorStats()) {
  await signInAsOperator(page);
  await mockApi<OperatorStats>(page, '**/operator/stats', stats);
  await page.goto('/stats');
}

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

        await expect(weekly(page)).toHaveAttribute(
          'aria-valuetext',
          'Week of 12 Oct, so far, Sign-ups 5, Activated 1, Activated so far 28',
        );
        await expect(
          page.getByRole('list', {name: 'Returning per source'}).getByRole('listitem'),
        ).toHaveText([
          'All sources 5',
          'newsletter 4',
          'a-very-long-referring-site-name.example 1',
          'direct 0',
        ]);

        const table = page.getByRole('table', {name: 'Counts by source'});
        await expect(table.getByRole('row').nth(1)).toHaveText(
          ['All sources', '54', '28', '5'].join(''),
        );
        await expect(table.getByRole('row')).toHaveCount(5);

        await page.getByRole('button', {name: /^Source/}).click();
        const inSheet = page.getByRole('dialog').getByRole('button', {name: 'newsletter'});
        await page.getByRole('menuitemradio', {name: 'newsletter'}).or(inSheet).click();
        await expect(weekly(page, 'newsletter')).toHaveAttribute(
          'aria-valuetext',
          'Week of 12 Oct, so far, Sign-ups 3, Activated 1, Activated so far 21',
        );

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
        expect((await boxOf(requested.getByRole('rowheader'))).width).toBeGreaterThan(120);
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

  await expect(
    page.getByRole('list', {name: 'Returning per source'}).getByRole('listitem').first(),
  ).toHaveText('All sources 0');
  await expect(page.getByRole('region', {name: 'Returning', exact: true})).toHaveText(/0123$/);
});

const secondWeek = async (page: Page) => {
  const {x, y, width, height} = await boxOf(weekly(page));
  return {x: x + (width * 1.5) / 6, y: y + height / 2};
};
const reading = (page: Page) => page.locator('[data-chart-reading]');
const SECOND_WEEK = 'Week of 14 Sep Sign-ups 11Activated 6Activated so far 15';

test('a pressed week is read above the chart, keys walk the weeks, and Week by week lists them all', async ({
  page,
  freshAccount: _account,
}) => {
  await openStats(page);
  const chart = weekly(page);
  await expect(chart).toHaveAttribute('aria-valuetext', /^Week of 12 Oct/);
  const {x, y} = await secondWeek(page);
  await page.mouse.click(x, y);
  await expect(reading(page)).toHaveText(SECOND_WEEK);
  await chart.press('Home');
  await expect(reading(page)).toContainText('Week of 7 Sep');
  await chart.press('Escape');
  await expect(reading(page)).toContainText('Week of 12 Oct, so far');

  await page.getByRole('button', {name: 'Week by week'}).click();
  await expect(page.getByRole('dialog').getByRole('table').getByRole('row')).toHaveText([
    'WeekSign-upsActivatedActivated so far',
    'Week of 7 Sep1899',
    'Week of 14 Sep11615',
    'Week of 21 Sep6318',
    'Week of 28 Sep7523',
    'Week of 5 Oct7427',
    'Week of 12 Oct, so far5128',
  ]);
});

test.describe('on a touch screen', () => {
  test.use({hasTouch: true, viewport: {width: 390, height: 844}});

  test('a tapped week is read above the chart', async ({page, freshAccount: _account}) => {
    await openStats(page);
    await expect(weekly(page)).toHaveAttribute('aria-valuetext', /^Week of 12 Oct/);
    const {x, y} = await secondWeek(page);
    await page.touchscreen.tap(x, y);
    await expect(reading(page)).toHaveText(SECOND_WEEK);
  });
});

test('at 320px with 150% text, reading the first and the last week never scrolls the page sideways', async ({
  page,
  freshAccount: _account,
}) => {
  await page.setViewportSize({width: 320, height: 640});
  await openStats(page);
  await expect(weekly(page)).toBeVisible();
  await atLargeText(page, async () => {
    for (const key of ['Home', 'End']) {
      await weekly(page).press(key);
      await expectNoHorizontalOverflow(page);
    }
  });
});

for (const theme of ['light', 'dark'] as const)
  test(`at 390px in ${theme}, a table wider than the screen scrolls with the arrow keys and shows its outline`, async ({
    page,
    freshAccount: _account,
  }) => {
    test.setTimeout(30_000);
    await page.setViewportSize({width: 390, height: 844});
    await storeTheme(page, theme);
    await openStats(page);
    await expectTheme(page, theme);
    for (const name of ['Counts by source', 'Tell us your bank requests']) {
      const group = page.getByRole('group', {name});
      const table = group.getByRole('table');
      await expect(table).toBeVisible();
      const left = async () => (await boxOf(table)).x;
      const before = await left();
      await group.focus();
      await page.keyboard.press('ArrowRight');
      await expect.poll(left, name).toBeLessThan(before);
    }
    await expectNoHorizontalOverflow(page);
    expect((await outlineFaults(page, 40)).faults).toEqual([]);
  });

test('counts in the tens of thousands stay whole on a small phone', async ({
  page,
  freshAccount: _account,
}) => {
  await page.setViewportSize({width: 320, height: 640});
  const stats = createOperatorStats();
  const weeks = stats.total.weeks.map((week) => ({...week, signUps: 48_250, activated: 31_400}));
  await openStats(page, {
    ...stats,
    total: {...stats.total, signUps: 289_500, activated: 188_400, returning: 94_200, weeks},
  });
  await expect(weekly(page)).toHaveAttribute(
    'aria-valuetext',
    'Week of 12 Oct, so far, Sign-ups 48,250, Activated 31,400, Activated so far 188,400',
  );
  await expect(page.getByRole('table', {name: 'Counts by source'})).toContainText(
    'All sources289,500188,40094,200',
  );
  expect(await brokenAmounts(page)).toEqual([]);
  await expectNoHorizontalOverflow(page);
});

test('a section that failed is tried again on its own while the others can be used', async ({
  page,
  freshAccount: _account,
}) => {
  test.setTimeout(30_000);
  await signInAsOperator(page);
  await mockApi<OperatorStats>(page, '**/operator/stats', createOperatorStats());
  let isBroken = true;
  await stackSetting(page, '**/operator/banks', (route) =>
    isBroken ? fulfillError(route, 503) : fulfillJson<OperatorBanks>(route, createOperatorBanks()),
  );
  await page.goto('/stats');
  const banks = page.getByRole('region', {name: 'Banks to add or fix'});
  await expect(banks.getByText("Couldn't load the banks")).toBeVisible({timeout: 15_000});
  await expect(page.getByRole('table', {name: 'Speed per page'})).toBeVisible();
  await expect(page.getByRole('textbox', {name: 'Account email'})).toBeEditable();
  isBroken = false;
  await banks.getByRole('button', {name: 'Try again'}).click();
  await expect(banks.getByRole('table', {name: 'Saved layouts'})).toBeVisible();
  await expect(banks.getByText("Couldn't load the banks")).toHaveCount(0);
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
  const banner = 'Imports are slow today. Your data is safe. '.repeat(12).slice(0, 500).trim();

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

test('the operator sets the daily sign-up limit, and a failed save keeps what was typed', async ({
  page,
  context,
  freshAccount: _account,
}) => {
  await signInAsOperator(page);
  await mockApi<OperatorStats>(page, '**/operator/stats', createOperatorStats());
  let settings = createOperatorSettings();
  const updates: OperatorControlSettingsUpdate[] = [];
  let isBroken = true;
  await stackSetting(page, '**/operator/settings', (route) => {
    if (route.request().method() !== 'PATCH')
      return fulfillJson<OperatorControlSettings>(route, settings);
    const update = route.request().postDataJSON() as OperatorControlSettingsUpdate;
    updates.push(update);
    if (isBroken) return fulfillError(route, 503);
    settings = {...settings, ...update};
    return fulfillJson<OperatorControlSettings>(route, settings);
  });
  await page.goto('/stats');
  const part = page.getByRole('region', {name: 'Daily sign-up limit'});
  const limit = part.getByRole('spinbutton', {name: 'Sign-ups a day'});
  const save = part.getByRole('button', {name: 'Save limit'});
  await expect(limit).toHaveValue('100');
  await expect(save).toBeDisabled();
  await limit.fill('2.5');
  await expect(save).toBeDisabled();

  await limit.fill('25');
  await save.click();
  await expect(part.getByText("Couldn't save. Try again.")).toBeVisible();
  await expect(limit).toHaveValue('25');
  isBroken = false;
  await limit.press('Enter');
  await expect(part.getByText('Limit saved: 25 a day.')).toBeVisible();
  await expect(save).toBeDisabled();
  await limit.fill('0');
  await save.click();
  await expect(part.getByText('Sign-up is closed.')).toBeVisible();
  expect(updates).toEqual([{signUpDailyLimit: 25}, {signUpDailyLimit: 25}, {signUpDailyLimit: 0}]);

  await limit.fill('30');
  await context.setOffline(true);
  await expect(part.getByText('Offline · Connect to save')).toBeVisible();
  await expect(save).toBeDisabled();
  await context.setOffline(false);
  await expect(save).toBeEnabled();
  await expect(limit).toHaveValue('30');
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
