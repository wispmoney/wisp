import type {Page} from '@playwright/test';
import type {TestBankDataRequest} from '@wisp/contracts';

import {HOME_NOW, paid, toCategorize} from '../../data/home-bank-data.data';
import {expect, home, test} from '../../fixtures';
import {boxOf, expectLoaded, layoutShifts, setTextSize} from '../../utils/layout';
import {movedPlaces, recordPlaces} from '../../utils/placed';
import {categoryRows, chooseDays, choosePeriod} from '../../utils/trends';

const OCTOBER = [
  paid('2026-10-01', '-1000.00', 'Example Housing', 'HOUSING_AND_UTILITIES'),
  paid('2026-10-06', '-25.00', 'Example Market', 'GROCERIES'),
  paid('2026-10-06', '-2.00', 'Example Cafe', 'EATING_OUT'),
  paid('2026-10-08', '-100.00', 'Example Store', 'SHOPPING'),
  paid('2026-10-08', '30.00', 'Example Store', 'REFUND'),
  paid('2026-10-10', '2500.00', 'Example Employer', 'INCOME'),
  paid('2026-10-12', '-8.00', 'Example Market', 'GROCERIES'),
  toCategorize('2026-10-15', '-9.00', 'Example Kiosk'),
  paid('2026-10-20', '-5.00', 'Example Transit', 'TRANSPORTATION'),
  paid('2026-10-22', '-7.00', 'Example Pharmacy', 'HEALTH'),
];

const bank = (transactions: TestBankDataRequest['accounts'][number]['transactions']) => ({
  syncedAt: '2026-11-05T11:00:00.000Z',
  accounts: [{transactionsFetchedThrough: '2026-11-05', transactions}],
});
const HISTORY = bank([
  ...['2026-04', '2026-05', '2026-06', '2026-07', '2026-08', '2026-09'].flatMap((month) => [
    paid(`${month}-01`, '-900.00', 'Example Housing', 'HOUSING_AND_UTILITIES'),
    paid(`${month}-25`, '-40.00', 'Example Market', 'GROCERIES'),
  ]),
  ...OCTOBER,
  paid('2026-11-02', '-11.00', 'Example Market', 'GROCERIES'),
]);

const latest = (page: Page) => page.getByRole('region', {name: /^(Latest transactions|Up to )/});
const nothingThatDay = (page: Page) =>
  latest(page).getByText('Nothing that day').filter({visible: true});
const lines = (page: Page) => latest(page).getByRole('listitem');
const day = (from: string, to: string) => encodeURIComponent(JSON.stringify({from, to}));

const pressKeys = async (page: Page, from: number, to: number) => {
  await home(page).chart.focus();
  const key = to < from ? 'ArrowLeft' : 'ArrowRight';
  for (let step = 0; step < Math.abs(to - from); step++) await page.keyboard.press(key);
};
const across = async (page: Page, onDay: number) => {
  const {x, y, width, height} = await boxOf(home(page).chart);
  return [x + (width * (onDay - 1)) / 30, y + height / 2] as const;
};

const WAYS = {
  'with the arrow keys': pressKeys,
  'by dragging the mouse': async (page: Page, from: number, to: number) => {
    await page.mouse.move(...(await across(page, from)));
    await page.mouse.down();
    await page.mouse.move(...(await across(page, to)), {steps: 12});
    await page.mouse.up();
  },
  'with a tap': async (page: Page, _from: number, to: number) =>
    page.touchscreen.tap(...(await across(page, to))),
};

test.use({timezoneId: 'Europe/Amsterdam', viewport: {width: 1440, height: 1000}, hasTouch: true});

test.beforeEach(({page}) => page.clock.setFixedTime(HOME_NOW));

for (const [way, pick] of Object.entries(WAYS))
  test(`picking a day ${way} makes the figures, the categories and the transactions count up to it, and Reset beside the categories returns to the whole month`, async ({
    page,
    bankData,
  }) => {
    await bankData(HISTORY);
    await page.goto('/?period=2026-10-01');
    const {chart, countedDays, figure, flow, section, spending} = home(page);
    await expect(figure).toHaveText('€1,126.00');
    await expect(flow('Income')).toHaveText('Income€2,500.00');
    await expect(flow('Left over')).toHaveText('Left over€1,374.00');
    await expect(countedDays).toHaveText('1 – 31 Oct');
    await expect(categoryRows(page)).toHaveText([
      'Housing and utilities€1,000.00',
      'Shopping€100.00',
      'Groceries€33.00',
      'Uncategorized€9.00',
      'Health and fitness€7.00',
      '3 more-€23.00',
    ]);
    await expect(latest(page)).toHaveAccessibleName('Up to 31 Oct');

    await pick(page, 31, 8);
    await expect(chart).toHaveAttribute('aria-valuetext', /^8 October, €1,097\.00 spent/);
    await expect(figure).toHaveText('€1,097.00');
    await expect(flow('Income')).toHaveText('Income€0.00');
    await expect(spending.getByRole('link', {name: /^Left over by then/})).toHaveText(
      'Left over by then-€1,097.00',
    );
    await expect(categoryRows(page)).toHaveText([
      'Housing and utilities€1,000.00',
      'Shopping€100.00',
      'Groceries€25.00',
      'Uncategorized€0.00',
      'Health and fitness€0.00',
      '3 more-€28.00',
    ]);
    await expect(latest(page)).toHaveAccessibleName('Up to 8 Oct');

    await section('By category')
      .getByRole('button', {name: '1 – 8 Oct, show the whole period'})
      .click();
    await expect(chart).toBeFocused();
    await expect(figure).toHaveText('€1,126.00');
    await expect(countedDays).toHaveText('1 – 31 Oct');
    await expect(latest(page)).toHaveAccessibleName('Up to 31 Oct');
  });

test("the transactions follow the picked day: that day's first, with their dates standing out, and a day without any says so", async ({
  page,
  bankData,
}) => {
  await bankData(HISTORY);
  await page.goto('/?period=2026-10-01');
  await expect(lines(page).first()).toContainText('Example Pharmacy');
  await pressKeys(page, 31, 8);
  await expect(latest(page)).toHaveAccessibleName('Up to 8 Oct');
  await expect(lines(page)).toHaveCount(6);
  await expect(lines(page).nth(1)).toContainText(/8 Oct.*Example Store/);
  await expect(lines(page).nth(2)).toContainText('6 Oct');
  const dateOf = (line: number) =>
    lines(page)
      .nth(line)
      .getByText(/^\d+ Oct$/)
      .last();
  await expect(dateOf(1)).toHaveCSS('font-weight', '500');
  await expect(dateOf(2)).not.toHaveCSS('font-weight', '500');
  await expect(nothingThatDay(page)).toBeHidden();

  await pressKeys(page, 8, 9);
  await expect(latest(page)).toHaveAccessibleName('Up to 9 Oct');
  await expect(nothingThatDay(page)).toBeVisible();
});

test('on a picked day every link opens the days up to it, and without one a category opens its page', async ({
  page,
  bankData,
}) => {
  await bankData(HISTORY);
  await page.goto('/?period=2026-10-01');
  const {figure, flow} = home(page);
  await expect(categoryRows(page).nth(1).getByRole('link')).toHaveAttribute(
    'href',
    '/trends/categories/SHOPPING?period=2026-10',
  );

  await pressKeys(page, 31, 8);
  await expect(latest(page)).toHaveAccessibleName('Up to 8 Oct');
  const upTo = day('2026-10-01', '2026-10-08');
  for (const [link, href] of [
    [figure, `date=${upTo}`],
    [flow('Income'), `date=${upTo}`],
    [categoryRows(page).nth(1).getByRole('link'), `date=${upTo}`],
    [latest(page).getByRole('link', {name: 'All', exact: true}), `date=${upTo}`],
    [categoryRows(page).nth(5).getByRole('link'), '/trends?period=2026-10-01&day=2026-10-08'],
  ] as const)
    await expect(link).toHaveAttribute('href', expect.stringContaining(href));
});

for (const {width, text} of [
  {width: 1440, text: '100%'},
  {width: 1000, text: '150%'},
  {width: 390, text: '100%'},
  {width: 320, text: '150%'},
])
  test(`at ${width}px and ${text} text, nothing changes place in any frame of a drag across the month, and the transactions are read once it rests`, async ({
    page,
    bankData,
  }) => {
    await bankData(HISTORY);
    await page.setViewportSize({width, height: 1000});
    await setTextSize(page, text);
    await recordPlaces(page);
    await page.goto('/?period=2026-10-01');
    await expect(home(page).figure).toBeVisible();
    await expectLoaded(page.getByRole('main'));
    const asked: string[] = [];
    page.on('request', (request) => {
      const {pathname, searchParams} = new URL(request.url());
      if (pathname.endsWith('/bank-transactions'))
        asked.push(searchParams.get('filter[date][to]') ?? '');
    });
    await page.evaluate(() => window.__placed.clear());
    await home(page).chart.hover();
    await page.mouse.down();
    for (const onDay of [28, 20, 14, 8, 2])
      await page.mouse.move(...(await across(page, onDay)), {steps: 4});
    await page.mouse.up();
    await expect(home(page).chart).toHaveAttribute('aria-valuetext', /^2 October/);
    await expect(latest(page)).toHaveAccessibleName('Up to 2 Oct');
    await expectLoaded(page.getByRole('main'));
    const isListed = /^(Latest transactions|Up to [^:]+): (li|a|p) /;
    expect((await movedPlaces(page)).filter((what) => !isListed.test(what))).toEqual([]);
    expect(asked[asked.length - 1]).toBe('2026-10-02');
    expect(asked.length).toBeLessThan(5);
  });

for (const width of [390, 1440])
  test(`at ${width}px, every length of period sets what counts it, stays in the address, and leaves the other sections alone`, async ({
    page,
    bankData,
  }) => {
    test.slow();
    await bankData(HISTORY);
    await page.setViewportSize({width, height: 1000});
    await page.goto('/');
    const {balance, countedDays, figure, periodButton, section} = home(page);
    await expect(periodButton).toHaveAccessibleName(/^Period, Nov(ember)? 2026$/);
    await expect(figure).toHaveText('€11.00');
    await expect(latest(page)).toHaveAccessibleName('Latest transactions');
    await expectLoaded(page.getByRole('main'));
    const steady = () =>
      Promise.all([balance, section('Coming up')].map((part) => part.textContent()));
    const before = await steady();
    const more = section('By category').getByRole('link', {name: / more/});
    for (const {choose, spent, range, address, title} of [
      {
        choose: () => choosePeriod(page, 'Week', 1),
        spent: '€0.00',
        range: '26 Oct – 1 Nov',
        address: /interval=week&period=2026-10-26$/,
        title: 'Up to 1 Nov',
      },
      {
        choose: () => choosePeriod(page, 'Quarter', 1),
        spent: '€2,820.00',
        range: '1 Jul – 30 Sep',
        address: /interval=quarter&period=2026-07-01$/,
        title: 'Up to 30 Sep',
      },
      {
        choose: () => choosePeriod(page, 'Year'),
        spent: '€6,777.00',
        range: '1 Jan – 5 Nov',
        address: /interval=year&period=2026-01-01$/,
        title: 'Latest transactions',
      },
      {
        choose: () => chooseDays(page, '2026-10-08', '2026-10-08'),
        spent: '€70.00',
        range: '8 Oct',
        address: /interval=custom&period=2026-10-08&to=2026-10-08$/,
        title: 'Up to 8 Oct',
      },
    ]) {
      await choose();
      await expect(page).toHaveURL(address);
      await expect(figure).toHaveText(spent);
      await expect(countedDays).toHaveText(range);
      await expect(latest(page)).toHaveAccessibleName(title);
      expect(await steady()).toEqual(before);
    }
    await page.reload();
    await expect(figure).toHaveText('€70.00');
    await choosePeriod(page, 'Year');
    await expect(more).toHaveAttribute('href', '/trends?interval=year&period=2026-01-01');
    await expect(more).toHaveText('3 more-€23.00');
  });

test('a period before the data starts, and one with a gap, say so and hold no categories', async ({
  page,
  bankData,
}) => {
  await bankData(HISTORY);
  await page.goto('/?period=2025-06-01');
  const {delta, section} = home(page);
  await expect(delta).toHaveText('No data for June 2025');
  await expect(section('By category')).toContainText('Your data starts on 1 April 2026.');
  await expect(latest(page)).toContainText('No transactions yet by then.');
});

const shareWidths = (page: Page) =>
  home(page)
    .section('By category')
    .locator('[data-share], [data-share-rest]')
    .evaluateAll((parts) => {
      const {width} = parts[0].getBoundingClientRect();
      const starts = parts.map((part) => part.getBoundingClientRect().left);
      return starts.slice(1).map((start, index) => ((start - starts[index]) / width) * 100);
    });

const spentOn = (names: Parameters<typeof paid>[3][]) =>
  names.map((category, index) => paid('2026-11-02', `-${20 - index}.00`, 'Example Shop', category));
const TWELVE: Parameters<typeof paid>[3][] = [
  'HOUSING_AND_UTILITIES',
  'GROCERIES',
  'EATING_OUT',
  'TRANSPORTATION',
  'SHOPPING',
  'HEALTH',
  'PERSONAL_CARE',
  'ENTERTAINMENT',
  'TRAVEL',
  'SERVICES',
  'EDUCATION',
  'INSURANCE',
];

for (const {categories, rows, last} of [
  {categories: 1, rows: 1, last: 'Housing and utilities€20.00'},
  {categories: 5, rows: 5, last: 'Shopping€16.00'},
  {categories: 6, rows: 6, last: 'Health and fitness€15.00'},
  {categories: 12, rows: 6, last: '7 more€84.00'},
])
  test(`with spending in ${categories} categories, By category shows ${rows} rows and a share of the bar for each category`, async ({
    page,
    bankData,
  }) => {
    await bankData(bank(spentOn(TWELVE.slice(0, categories))));
    await page.goto('/');
    await expect(categoryRows(page)).toHaveCount(rows);
    await expect(categoryRows(page).last()).toHaveText(last);
    const widths = await shareWidths(page);
    expect(widths).toHaveLength(categories);
    const spent = TWELVE.slice(0, categories).map((_, index) => 20 - index);
    const all = spent.reduce((sum, one) => sum + one, 0);
    expect(
      layoutShifts(
        spent.map((one) => (one / all) * 100),
        widths,
      ),
    ).toEqual([]);
  });

test('refunds stand last, below zero, and take no share of the bar', async ({page, bankData}) => {
  await bankData(
    bank([
      paid('2026-11-01', '-50.00', 'Example Market', 'GROCERIES'),
      paid('2026-11-02', '-10.00', 'Example Store', 'SHOPPING'),
      paid('2026-11-03', '35.00', 'Example Store', 'REFUND'),
    ]),
  );
  await page.goto('/');
  await expect(categoryRows(page)).toHaveText([
    'Groceries€50.00',
    'Shopping€10.00',
    'Refund-€35.00',
  ]);
  expect(layoutShifts([(50 / 60) * 100, (10 / 60) * 100, 0], await shareWidths(page))).toEqual([]);
});

test('a month with income alone says there is no spending by category', async ({
  page,
  bankData,
}) => {
  await bankData(bank([paid('2026-11-02', '500.00', 'Example Employer', 'INCOME')]));
  await page.goto('/');
  await expect(home(page).section('By category')).toContainText('No spending in this period.');
});
