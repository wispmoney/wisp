import type {Page} from '@playwright/test';
import {
  type ErrorResponse,
  type NotCountedRequest,
  type NotCountedResult,
  OPERATOR_ERROR_COPY,
  OPERATOR_ERROR_MESSAGES,
  type OperatorAiSpend,
  type OperatorBanks,
  type OperatorChange,
  type OperatorChanges,
  type OperatorControlSettings,
  type OperatorControlSettingsUpdate,
  type OperatorErrorCode,
  type OperatorStats,
  type OperatorWebVitals,
  type SupportBanner,
} from '@wisp/contracts';

import {
  createOperatorAiSpend,
  createOperatorBanks,
  createOperatorSettings,
  createOperatorStats,
  createOperatorWebVitals,
} from '../../data/operator.data';
import {expect, test} from '../../fixtures';
import {
  fulfillError,
  fulfillJson,
  holdRequests,
  mockApi,
  stackSetting,
} from '../../utils/api-mocks';
import {outlineFaults} from '../../utils/focus';
import {
  animationsSettled,
  atLargeText,
  atUsualText,
  boxOf,
  brokenAmounts,
  expectLoaded,
  expectNoHorizontalOverflow,
  expectOwnFonts,
  expectTheme,
  layoutShifts,
  pageScroller,
  setTextSize,
  storeTheme,
} from '../../utils/layout';
import {signInAsOperator} from '../../utils/operator';
import {countAfterToasts} from '../../utils/toasts';

test.use({timezoneId: 'Europe/Amsterdam'});

const LONGEST_BANNER = 'Imports are slow. '.repeat(28).slice(0, 499) + '.';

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
        await expectOwnFonts(page.getByRole('main'));
        await expectNoHorizontalOverflow(page);
      });
    });
  }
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

test('a week the mouse points at or presses is read above the chart, keys walk the weeks, and Week by week lists them all', async ({
  page,
  freshAccount: _account,
}) => {
  await openStats(page);
  const chart = weekly(page);
  await expect(chart).toHaveAttribute('aria-valuetext', /^Week of 12 Oct/);
  const {x, y} = await secondWeek(page);
  await page.mouse.move(x, y);
  await expect(reading(page)).toHaveText(SECOND_WEEK);
  await page.getByRole('button', {name: 'Week by week'}).hover();
  await expect(reading(page)).toContainText('Week of 12 Oct, so far');
  await page.mouse.click(x, y);
  await expect(reading(page)).toHaveText(SECOND_WEEK);
  await chart.press('Home');
  await expect(reading(page)).toContainText('Week of 7 Sep');
  await chart.press('Escape');
  await expect(reading(page)).toContainText('Week of 12 Oct, so far');

  await page.getByRole('button', {name: 'Week by week'}).click();
  await expect(page.getByRole('dialog').getByRole('table').getByRole('row')).toHaveText([
    'WeekSign-upsActivatedActivated so far',
    '7 Sep1899',
    '14 Sep11615',
    '21 Sep6318',
    '28 Sep7523',
    '5 Oct7427',
    '12 Oct, so far5128',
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

    await page.getByRole('button', {name: 'Week by week'}).tap();
    const table = page.getByRole('dialog').getByRole('table');
    await expect(table.getByRole('columnheader', {name: 'Activated so far'})).toBeVisible();
    await animationsSettled(page.getByRole('dialog'));
    const hidden = await table
      .locator('../..')
      .evaluate(({scrollWidth, clientWidth}) => scrollWidth - clientWidth);
    expect(hidden).toBe(0);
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

for (const width of [1440, 390, 320])
  test(`at ${width}px large counts, a long source and a 500-character banner stay whole, also at 150% text`, async ({
    page,
    freshAccount: _account,
  }) => {
    await page.setViewportSize({width, height: 900});
    const stats = createOperatorStats();
    const weeks = stats.total.weeks.map((week) => ({...week, signUps: 48_250, activated: 31_400}));
    const large = {signUps: 289_500, activated: 188_400, returning: 94_200, weeks};
    const source = 'a-very-long-referring-site-name-without-any-space.newsletter.example';
    await signInAsOperator(page);
    await mockApi<OperatorControlSettings>(
      page,
      '**/operator/settings',
      createOperatorSettings({supportBanner: LONGEST_BANNER}),
    );
    await mockApi<OperatorChanges>(page, '**/operator/changes', {
      changes: [
        {
          control: 'support_banner',
          value: LONGEST_BANNER,
          operator: 'user@example.com',
          at: '2026-10-15T09:30:00.000Z',
        },
      ],
    });
    await mockApi<OperatorStats>(page, '**/operator/stats', {
      ...stats,
      total: large,
      sources: [{source, ...large}],
    });
    await page.goto('/stats');
    await expect(weekly(page)).toHaveAttribute(
      'aria-valuetext',
      'Week of 12 Oct, so far, Sign-ups 48,250, Activated 31,400, Activated so far 188,400',
    );
    await expect(page.getByRole('table', {name: 'Counts by source'})).toContainText(
      `${source}289,500188,40094,200`,
    );
    await expectLoaded(page);
    const returning = page.getByRole('region', {name: 'Returning', exact: true});
    const bars = await boxOf(returning.getByRole('list'));
    const label = await boxOf(returning.getByText('50k', {exact: true}));
    await expect(returning).toHaveText(/050k100k150k$/);
    expect(label.x + label.width / 2).toBeCloseTo(bars.x + bars.width / 3, 0);
    await expect(page.getByRole('list', {name: 'Latest changes'})).toContainText(LONGEST_BANNER);
    for (const at of [atUsualText, atLargeText])
      await at(page, async () => {
        expect(await brokenAmounts(page)).toEqual([]);
        await expectNoHorizontalOverflow(page);
      });
  });

for (const width of [1440, 390])
  test(`at ${width}px a slow section leaves the others usable, is read again after a change, and moves nothing that is being read`, async ({
    page,
    freshAccount: _account,
  }) => {
    await page.setViewportSize({width, height: 900});
    await signInAsOperator(page);
    await mockApi<OperatorStats>(page, '**/operator/stats', createOperatorStats());
    await mockApi<NotCountedResult>(page, '**/operator/not-counted', {matched: true});
    const banks = createOperatorBanks();
    const layouts = Array.from({length: 20}, (_, at) => ({
      ...banks.layouts[0],
      bank: `Example Bank ${at + 1}`,
    }));
    await mockApi<OperatorBanks>(page, '**/operator/banks', {...banks, layouts});
    const answer = await holdRequests(page, '**/operator/banks');
    try {
      await page.goto('/stats');
      const speed = page.getByRole('region', {name: 'Speed on real devices'});
      await expect(speed.getByRole('table')).toBeVisible();
      await page.getByRole('textbox', {name: 'Account email'}).fill('test@example.com');
      await page.getByRole('button', {name: 'Leave out of counts'}).click();
      await expect(page.getByText('Left out of the counts.').first()).toBeVisible();
      await expect.poll(() => answer.held.length).toBe(2);
      await expect(page.getByRole('table', {name: 'Saved layouts'})).toHaveCount(0);
      await speed.evaluate((section) => section.scrollIntoView({block: 'center'}));
      await expectLoaded(speed);
      const {y} = await boxOf(speed);
      answer();
      await expect(page.getByRole('table', {name: 'Saved layouts'})).toBeAttached();
      // Browsers: a page scrolls by whole pixels, and what grew above has a height with a fraction.
      await expect.poll(async () => Math.abs((await boxOf(speed)).y - y)).toBeLessThan(1);
    } finally {
      answer();
    }
  });

const mockFilled = (page: Page) =>
  mockApi<OperatorStats>(page, '**/operator/stats', createOperatorStats());

async function mockEmpty(page: Page) {
  await mockApi<OperatorStats>(page, '**/operator/stats', {
    ...createOperatorStats(),
    total: {signUps: 0, activated: 0, returning: 0, weeks: []},
    sources: [],
  });
  await mockApi<OperatorAiSpend>(page, '**/operator/ai-spend', {
    ...createOperatorAiSpend(),
    kinds: [],
  });
  await mockApi<OperatorBanks>(page, '**/operator/banks', {requests: [], layouts: [], misses: []});
  await mockApi<OperatorWebVitals>(page, '**/operator/web-vitals', {
    ...createOperatorWebVitals(),
    vitals: [],
  });
}

const VISITS = {
  first: () => Promise.resolve(),
  later: async (page: Page) => {
    await page.goto('/stats');
    await expect(page.getByRole('spinbutton', {name: 'Sign-ups a day'})).toHaveValue('100');
    await expect(page.locator('section[data-read]')).toHaveCount(7);
    await expectLoaded(page);
  },
};

const placesOnPage = (page: Page) =>
  pageScroller(page).evaluate((scroller) =>
    Object.fromEntries(
      [
        'section[data-read]',
        'section[aria-label="Not counted"]',
        'section[aria-label="Latest changes"]',
      ]
        .flatMap((parts) => [...scroller.querySelectorAll(parts)])
        .map((part) => [
          part.getAttribute('aria-label')!,
          part.getBoundingClientRect().top + scroller.scrollTop,
        ]),
    ),
  );

for (const [width, text] of [
  [1440, '100%'],
  [390, '100%'],
  [320, '150%'],
] as const)
  for (const [answers, mock, visits] of [
    ['full', mockFilled, ['later']],
    ['empty', mockEmpty, ['first', 'later']],
  ] as const)
    for (const visit of visits)
      test(`at ${width}px and ${text} text, on a ${visit} visit, trying a failed section again moves nothing when its answer is ${answers}`, async ({
        page,
        freshAccount: _account,
      }) => {
        await page.setViewportSize({width, height: 900});
        await setTextSize(page, text);
        await signInAsOperator(page);
        await mock(page);
        await VISITS[visit](page);
        let isBroken = true;
        for (const path of ['stats', 'ai-spend', 'banks', 'web-vitals', 'settings'])
          await stackSetting(page, `**/operator/${path}`, (route) =>
            isBroken ? fulfillError(route, 429) : route.fallback(),
          );
        await page.goto('/stats');
        const retries = page.getByRole('main').getByRole('button', {name: 'Try again'});
        await expect(retries).toHaveCount(5);
        await expectLoaded(page);
        const failed = await placesOnPage(page);
        expect(Object.keys(failed)).toHaveLength(9);
        isBroken = false;
        for (let left = 4; left >= 0; left--) {
          await retries.first().click();
          await expect(retries).toHaveCount(left);
          expect(layoutShifts(failed, await placesOnPage(page))).toEqual([]);
        }
      });

test('a section that failed is tried again on its own while the others can be used', async ({
  page,
  freshAccount: _account,
}) => {
  await signInAsOperator(page);
  await mockApi<OperatorStats>(page, '**/operator/stats', createOperatorStats());
  let isBroken = true;
  await stackSetting(page, '**/operator/banks', (route) =>
    isBroken ? fulfillError(route, 429) : fulfillJson<OperatorBanks>(route, createOperatorBanks()),
  );
  await page.goto('/stats');
  const banks = page.getByRole('region', {name: 'Banks to add or fix'});
  await expect(banks.getByText("Couldn't load the banks")).toBeVisible();
  expect(await countAfterToasts(page, page.getByRole('alert').filter({hasText: /./}))).toBe(1);
  await expect(page.getByRole('table', {name: 'Speed per page'})).toBeVisible();
  await expect(page.getByRole('textbox', {name: 'Account email'})).toBeEditable();
  isBroken = false;
  await banks.getByRole('button', {name: 'Try again'}).click();
  await expect(banks.getByRole('table', {name: 'Saved layouts'})).toBeVisible();
  await expect(banks.getByText("Couldn't load the banks")).toBeHidden();
});

for (const [code, action] of [
  ['not_operator', null],
  ['operator_two_factor_off', 'Open Login and security'],
  ['operator_two_factor_session', 'Log out'],
] as const)
  test(`says why the page can't be opened: ${code}`, async ({page, freshAccount: _account}) => {
    await signInAsOperator(page);
    await mockApi<ErrorResponse<OperatorErrorCode>>(
      page,
      '**/operator/stats',
      {statusCode: 403, message: OPERATOR_ERROR_MESSAGES[code], code},
      403,
    );
    await page.goto('/stats');
    const {title, description} = OPERATOR_ERROR_COPY[code];
    await expect(page.getByRole('heading', {name: title})).toBeVisible();
    await expect(page.getByText(description)).toBeVisible();
    const ways = page.getByRole('main').locator('a, button').filter({hasText: /./});
    await expect(ways).toHaveText(action ? [action] : []);
  });

test('a new Wisp says in every section that there is nothing yet', async ({
  page,
  freshAccount: _account,
}) => {
  await signInAsOperator(page);
  await mockEmpty(page);
  await page.goto('/stats');
  for (const words of [
    'No sign-ups yet.',
    'No model calls since 1 Nov.',
    'No requests yet.',
    'No saved layouts yet.',
    'No missed files.',
    'No samples yet.',
    'No changes yet.',
  ])
    await expect(page.getByText(words)).toBeVisible();
});

test('the operator sets the support banner and sees it on Help, with the change logged', async ({
  page,
  freshAccount: _account,
}) => {
  await signInAsOperator(page);
  await mockApi<OperatorStats>(page, '**/operator/stats', createOperatorStats());
  let settings: OperatorControlSettings = createOperatorSettings();
  const changes: OperatorChange[] = [
    {
      control: 'sign_up_daily_limit',
      value: '50',
      operator: null,
      at: '2026-10-14T09:30:00.000Z',
    },
  ];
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
  const banner = LONGEST_BANNER;

  await page.goto('/stats');
  await page.getByRole('textbox', {name: 'Support banner text'}).fill(banner);
  await page.getByRole('button', {name: 'Save banner'}).click();
  const answer = page.getByRole('region', {name: 'Support banner'}).getByRole('status');
  await expect(answer).toHaveText('Banner saved.');
  const log = page.getByRole('list', {name: 'Latest changes'});
  await expect(log).toContainText(`Support banner ${banner}`);
  await expect(log).toContainText('15 Oct 2026, 11:30 by user@example.com');
  await expect(log).toContainText('Daily sign-up limit 5014 Oct 2026, 11:30 by a deleted account');

  await page.getByRole('textbox', {name: 'Support banner text'}).fill('');
  await page.getByRole('button', {name: 'Save banner'}).click();
  await expect(answer).toHaveText('Banner removed.');
  await page.getByRole('textbox', {name: 'Support banner text'}).fill(banner);
  await page.getByRole('button', {name: 'Save banner'}).click();
  await expect(answer).toHaveText('Banner saved.');

  await page.goto('/help');
  await expect(page.getByRole('main').getByRole('status')).toHaveText(banner);
});

test('the not-counted control says only whether the email matched an account', async ({
  page,
  freshAccount: _account,
}) => {
  await signInAsOperator(page);
  await mockApi<OperatorStats>(page, '**/operator/stats', createOperatorStats());
  let isBroken = false;
  await stackSetting(page, '**/operator/stats', (route) =>
    isBroken ? fulfillError(route, 429) : fulfillJson<OperatorStats>(route, createOperatorStats()),
  );
  const requests: NotCountedRequest[] = [];
  await stackSetting(page, '**/operator/not-counted', (route) => {
    const body = route.request().postDataJSON() as NotCountedRequest;
    requests.push(body);
    isBroken = requests.length === 1;
    return fulfillJson<NotCountedResult>(route, {matched: body.email === 'test@example.com'});
  });

  await page.goto('/stats');
  const part = page.getByRole('region', {name: 'Not counted'});
  const answer = part.getByRole('status');
  const email = part.getByRole('textbox', {name: 'Account email'});
  await email.fill('invalid');
  await expect(page.getByRole('button', {name: 'Leave out of counts'})).toBeDisabled();
  await expect(page.getByRole('button', {name: 'Count again'})).toBeDisabled();
  await email.fill(' test@example.com ');
  await page.getByRole('button', {name: 'Leave out of counts'}).click();
  await expect(answer).toHaveText('Left out of the counts.');
  const stale = page.getByText("Couldn't update the counts.");
  await expect(stale).toBeVisible();
  expect(await countAfterToasts(page, page.getByRole('alert').filter({hasText: /./}))).toBe(1);
  await expect(page.getByText(/^Counts on 15 October 2026\. Accounts marked/)).toBeVisible();
  await expect(page.getByRole('table', {name: 'Counts by source'})).toBeVisible();
  isBroken = false;
  await page.getByRole('main').getByRole('button', {name: 'Try again'}).click();
  await expect(stale).toBeHidden();
  await page.getByRole('button', {name: 'Count again'}).click();
  await expect(answer).toHaveText('Counted again.');

  await email.fill('someone@example.com');
  await page.getByRole('button', {name: 'Leave out of counts'}).click();
  await expect(answer).toHaveText('No account has this email.');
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
  let isReadBroken = false;
  let answerLate!: () => void;
  const late = new Promise<void>((resolve) => (answerLate = resolve));
  await stackSetting(page, '**/operator/settings', async (route) => {
    if (route.request().method() !== 'PATCH') {
      const stored = settings;
      if (updates.length === 1) await late;
      if (isReadBroken) return fulfillError(route, 429);
      return fulfillJson<OperatorControlSettings>(route, stored);
    }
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
  await expect(part.getByRole('alert')).toHaveText("Couldn't save. Try again.");
  expect(await countAfterToasts(page, page.getByRole('alert').filter({hasText: /./}))).toBe(1);
  await expect(limit).toHaveValue('25');
  isBroken = false;
  const lateAnswer = page.waitForResponse(
    (response) =>
      response.url().endsWith('/operator/settings') && response.request().method() === 'GET',
  );
  try {
    await limit.press('Enter');
    await expect(part.getByRole('status')).toHaveText('Limit saved: 25 a day.');
  } finally {
    answerLate();
  }
  await (await lateAnswer).finished();
  await expect(limit).toHaveValue('25');
  await expect(save).toBeDisabled();
  await limit.fill('0');
  await save.click();
  await expect(part.getByRole('status')).toHaveText('Sign-up is closed.');
  expect(updates).toEqual([{signUpDailyLimit: 25}, {signUpDailyLimit: 25}, {signUpDailyLimit: 0}]);

  isBroken = true;
  isReadBroken = true;
  await limit.fill('30');
  await save.click();
  const controls = page.getByRole('region', {name: 'Controls'});
  await expect(controls.getByText("Couldn't update the controls.")).toBeVisible();
  await expect(limit).toHaveValue('30');
  isReadBroken = false;
  await controls.getByRole('button', {name: 'Try again'}).click();
  await expect(controls.getByText("Couldn't update the controls.")).toBeHidden();

  await context.setOffline(true);
  await expect(part.getByRole('status')).toHaveText('Offline · Connect to save');
  await expect(save).toBeDisabled();
  await context.setOffline(false);
  await expect(save).toBeEnabled();
  await expect(limit).toHaveValue('30');
});

test('a banner and a limit that are saved at the same time are both kept', async ({
  page,
  freshAccount: _account,
}) => {
  await openStats(page);
  let settings = createOperatorSettings();
  let answerBanner!: () => void;
  const bannerAnswered = new Promise<void>((resolve) => (answerBanner = resolve));
  await stackSetting(page, '**/operator/settings', async (route) => {
    if (route.request().method() !== 'PATCH')
      return fulfillJson<OperatorControlSettings>(route, settings);
    const update = route.request().postDataJSON() as OperatorControlSettingsUpdate;
    settings = {...settings, ...update};
    const answer = settings;
    if (update.supportBanner) await bannerAnswered;
    return fulfillJson<OperatorControlSettings>(route, answer);
  });
  const banner = page.getByRole('region', {name: 'Support banner'});
  const limit = page.getByRole('region', {name: 'Daily sign-up limit'});
  try {
    await banner.getByRole('textbox').fill('Imports are slow.');
    await banner.getByRole('button').click();
    await limit.getByRole('spinbutton').fill('30');
    await limit.getByRole('button').click();
    await expect(limit.getByRole('button')).toHaveAttribute('aria-busy', 'true');
  } finally {
    answerBanner();
  }
  await expect(banner.getByRole('status')).toHaveText('Banner saved.');
  await expect(limit.getByRole('status')).toHaveText('Limit saved: 30 a day.');
  await expect(banner.getByRole('textbox')).toHaveValue('Imports are slow.');
  await expect(limit.getByRole('spinbutton')).toHaveValue('30');
});

test('Settings links the stats page for the operator only', async ({
  page,
  freshAccount: _account,
}) => {
  await signInAsOperator(page);
  await page.goto('/settings');
  const nav = page.getByRole('navigation', {name: 'Settings sections'});
  await expect(nav.getByRole('link', {name: 'Stats'})).toHaveAttribute('href', '/stats');

  await page.unroute('**/accounts/me');
  await page.reload();
  await expect(nav.getByRole('link', {name: 'Login and security'})).toBeVisible();
  await expect(nav.getByRole('link', {name: 'Stats'})).toHaveCount(0);
});
