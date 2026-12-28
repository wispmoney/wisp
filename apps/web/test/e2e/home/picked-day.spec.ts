import type {Page} from '@playwright/test';
import type {TestBankDataRequest} from '@wisp/contracts';

import {HOME_NOW, paid, toCategorize} from '../../data/home-bank-data.data';
import {expect, home, settingsDialog, test, transactionDetails} from '../../fixtures';
import {holdRequests, rateLimited} from '../../utils/api-mocks';
import {nextFrames} from '../../utils/bank-refresh';
import {
  boxOf,
  expectLoaded,
  layoutShifts,
  pageScrollSettled,
  pageScroller,
  setTextSize,
} from '../../utils/layout';
import {movedPlaces, recordPlaces} from '../../utils/placed';
import {recordQueries} from '../../utils/requests';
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
const BEFORE_THE_GAP = ['2026-04', '2026-05', '2026-06'].map((month) =>
  paid(`${month}-01`, '-900.00', 'Example Housing', 'HOUSING_AND_UTILITIES'),
);
const HISTORY = bank([
  ...['2026-04', '2026-05', '2026-06', '2026-07', '2026-08', '2026-09'].flatMap((month) => [
    paid(`${month}-01`, '-900.00', 'Example Housing', 'HOUSING_AND_UTILITIES'),
    paid(`${month}-25`, '-40.00', 'Example Market', 'GROCERIES'),
  ]),
  ...OCTOBER,
  paid('2026-11-02', '-11.00', 'Example Market', 'GROCERIES'),
]);

const nothingThatDay = (page: Page) =>
  home(page).latest.getByText('Nothing that day').filter({visible: true});
const lines = (page: Page) => home(page).latest.getByRole('listitem');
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

test.use({
  timezoneId: 'Europe/Amsterdam',
  viewport: {width: 1440, height: 1000},
  hasTouch: true,
  serviceWorkers: 'block',
});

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
    await expect(home(page).latest).toHaveAccessibleName('Up to 31 Oct');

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
    await expect(home(page).latest).toHaveAccessibleName('Up to 8 Oct');

    await section('By category')
      .getByRole('button', {name: '1 – 8 Oct, show the whole period'})
      .click();
    await expect(chart).toBeFocused();
    await expect(figure).toHaveText('€1,126.00');
    await expect(countedDays).toHaveText('1 – 31 Oct');
    await expect(home(page).latest).toHaveAccessibleName('Up to 31 Oct');
  });

test("pointing at a day reads it with everything in the chart's section, and only a press takes the sections below and the address to it", async ({
  page,
  bankData,
}) => {
  await bankData(HISTORY);
  await recordPlaces(page);
  await page.goto('/?period=2026-10-01');
  const {chart, countedDays, dayPin, figure, flow, latest, onlyDay, reset, spending} = home(page);
  await expect(figure).toHaveText('€1,126.00');
  await expectLoaded(page.getByRole('main'));
  const asked = recordQueries(page, /./).all;
  await page.evaluate(() => window.__placed.clear());

  await page.mouse.move(...(await across(page, 8)));
  await expect(figure).toHaveText('€1,097.00');
  await expect(dayPin).toHaveText('8 Oct');
  await expect(onlyDay).toHaveText('On 8 Oct: €70.00');
  await expect(flow('Income')).toHaveText('Income€0.00');
  await expect(flow('Left over')).toHaveText('Left over by then-€1,097.00');
  await nextFrames(page);
  await expect(countedDays).toHaveText('1 – 31 Oct');
  await expect(latest).toHaveAccessibleName('Up to 31 Oct');
  await expect(chart).toHaveAttribute('aria-valuetext', /^31 October/);
  await expect(reset).toHaveCount(0);
  await spending.getByRole('heading').hover();
  await expect(figure).toHaveText('€1,126.00');
  await expect(flow('Income')).toHaveText('Income€2,500.00');
  await expect(page).toHaveURL('/?period=2026-10-01');
  expect(await movedPlaces(page)).toEqual([]);
  expect(asked).toEqual([]);

  await page.mouse.click(...(await across(page, 8)));
  await expect(countedDays).toHaveText('1 – 8 Oct');
  await expect(page).toHaveURL('/?period=2026-10-01&day=2026-10-08');
  await page.mouse.move(...(await across(page, 12)));
  await expect(flow('Income')).toHaveText('Income€2,500.00');
  await onlyDay.hover();
  await expect(onlyDay).toHaveText('On 8 Oct: €70.00');
});

test("the transactions follow the picked day: that day's first, with their dates standing out, and a day without any says so", async ({
  page,
  bankData,
}) => {
  await bankData(HISTORY);
  await page.goto('/?period=2026-10-01');
  await expect(lines(page).first()).toContainText('Example Pharmacy');
  await pressKeys(page, 31, 8);
  await expect(home(page).latest).toHaveAccessibleName('Up to 8 Oct');
  await expect(lines(page)).toHaveCount(5);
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
  await expect(home(page).latest).toHaveAccessibleName('Up to 9 Oct');
  await expect(nothingThatDay(page)).toBeVisible();
  await expect(
    home(page).spending.getByText('Nothing spent on 9 Oct', {exact: true}),
  ).toBeVisible();
  await expect(home(page).onlyDay).toHaveCount(0);
});

const datesOf = (page: Page) =>
  lines(page).evaluateAll((rows) =>
    rows.map((row) => row.textContent.match(/\d{1,2} (Oct|Nov)/)?.[0]),
  );

test('the transactions are those of the period alone, and All and each payment open the same days', async ({
  page,
  bankData,
}) => {
  await bankData(HISTORY);
  await page.goto('/');
  const {section} = home(page);
  const all = home(page).latest.getByRole('link', {name: 'All', exact: true});
  await expect(home(page).latest).toHaveAccessibleName('Latest transactions');
  await expect.poll(() => datesOf(page)).toEqual(['2 Nov']);
  const november = `date=${day('2026-11-01', '2026-11-30')}`;
  expect(await all.getAttribute('href')).toContain(november);
  expect(await lines(page).getByRole('link').getAttribute('href')).toContain(november);

  await page.goto('/?interval=custom&period=2026-10-08&to=2026-10-10');
  await expect.poll(() => datesOf(page)).toEqual(['10 Oct', '8 Oct', '8 Oct']);
  await page.goto('/?interval=custom&period=2026-10-09&to=2026-10-09');
  await expect(home(page).latest).toContainText('No transactions in this period.');
  await expect(section('By category')).toContainText('No spending in this period.');
  expect(await all.getAttribute('href')).toContain(`date=${day('2026-10-09', '2026-10-09')}`);
});

test("on a phone, Back from a payment's details returns to Home where it was left, on its picked day", async ({
  page,
  bankData,
}) => {
  await page.setViewportSize({width: 390, height: 700});
  await bankData(HISTORY);
  await page.goto('/?period=2026-10-01&day=2026-10-12');
  const {latest} = home(page);
  const payment = latest.getByRole('listitem').getByRole('link').last();
  await expect(payment).toBeVisible();
  await expectLoaded(page.getByRole('main'));
  await pageScroller(page).evaluate((element) => (element.scrollTop = element.scrollHeight));
  await pageScrollSettled(page);
  const before = await boxOf(payment);
  await payment.press('Enter');
  await expect(transactionDetails(page).root).toBeVisible();
  await page.goBack();
  await expect(latest).toHaveAccessibleName('Up to 12 Oct');
  await expect(payment).toBeFocused();
  await expect.poll(async () => layoutShifts(before, await boxOf(payment))).toEqual([]);
});

test('after days without payments, Latest transactions keeps its place while other days load and after a reload', async ({
  page,
  bankData,
}) => {
  await bankData(HISTORY);
  await page.goto('/?interval=custom&period=2026-10-09&to=2026-10-09');
  const {latest, previousPeriod} = home(page);
  await expect(latest).toContainText('No transactions in this period.');
  await expectLoaded(page.getByRole('main'));
  for (const {open, shown} of [
    {open: () => page.reload(), shown: 'No transactions in this period.'},
    {open: () => previousPeriod.click(), shown: 'Example Store'},
  ]) {
    await page.evaluate(() => localStorage.removeItem('wisp-offline-cache'));
    const list = await holdRequests(page, '**/bank-transactions?**');
    try {
      await open();
      await expect(latest.locator('[aria-busy="true"]')).toBeVisible();
    } finally {
      list();
    }
    await expect(latest).toContainText(shown);
  }
});

test('with an account whose balance has no date, what follows Total balance keeps its place on a repeat visit', async ({
  page,
  bankData,
}) => {
  const {accounts} = HISTORY;
  await bankData({...HISTORY, syncedAt: null, accounts: [{...accounts[0], balance: '100.00'}]});
  await page.goto('/');
  const {balance, section} = home(page);
  await expect(balance).toContainText('€100.00');
  await expect(balance).not.toContainText('Updated');
  await expectLoaded(page.getByRole('main'));
  const {y} = await boxOf(section('By category'));
  await page.evaluate(() => localStorage.removeItem('wisp-offline-cache'));
  const connections = await holdRequests(page, '**/bank-connections');
  try {
    await page.reload();
    await expect(section('By category')).toContainText('€11.00');
    expect(layoutShifts(y, (await boxOf(section('By category'))).y)).toEqual([]);
  } finally {
    connections();
  }
  await expect(balance).toContainText('€100.00');
  expect(layoutShifts(y, (await boxOf(section('By category'))).y)).toEqual([]);
});

test('with a picked day in the address and spending that fails, the transactions and All go up to that day', async ({
  page,
  bankData,
}) => {
  await bankData(HISTORY);
  await rateLimited(page, '**/bank-transactions/spending-pace?**', {
    body: {statusCode: 429, message: 'Too Many Requests'},
  });
  await page.goto('/?period=2026-10-01&day=2026-10-08');
  await expect(home(page).spending).toContainText("Couldn't load your spending");
  await expect(home(page).latest).toHaveAccessibleName('Up to 8 Oct');
  await expect.poll(() => datesOf(page)).toEqual(['8 Oct', '8 Oct', '6 Oct', '6 Oct', '1 Oct']);
  const all = home(page).latest.getByRole('link', {name: 'All', exact: true});
  expect(await all.getAttribute('href')).toContain(`date=${day('2026-10-01', '2026-10-08')}`);
});

test("a day picked in Home's own month asks for nothing new, stays with its month when newer data arrives, and a reset gives the plain address back", async ({
  page,
  bankData,
}) => {
  await bankData({
    ...bank(OCTOBER),
    accounts: [{transactionsFetchedThrough: '2026-10-22', transactions: OCTOBER}],
  });
  await page.goto('/');
  const {chart, countedDays, periodButton, reset} = home(page);
  await expect(periodButton).toHaveAccessibleName('Period, October 2026');
  await expectLoaded(page.getByRole('main'));
  const asked = recordQueries(page, /spending-pace$/).all;
  await pressKeys(page, 22, 8);
  await expect(page).toHaveURL('/?period=2026-10-01&day=2026-10-08');
  await reset.click();
  await expect(page).toHaveURL('/');
  await expect(countedDays).toHaveText('1 – 22 Oct');
  await pressKeys(page, 22, 8);
  await expect(page).toHaveURL('/?period=2026-10-01&day=2026-10-08');
  await expect(home(page).latest).toHaveAccessibleName('Up to 8 Oct');
  expect(asked).toEqual([]);
  await page.reload();
  await expect(chart).toHaveAttribute('aria-valuetext', /^8 October/);
  await reset.click();
  await expect(page).toHaveURL('/');
  await pressKeys(page, 22, 8);
  await expect(page).toHaveURL('/?period=2026-10-01&day=2026-10-08');

  await bankData({
    ...bank([paid('2026-11-02', '-11.00', 'Example Market', 'GROCERIES')]),
    bankName: 'Example Second Bank',
  });
  await home(page).latest.getByRole('link', {name: 'All', exact: true}).click();
  await expect(page.getByRole('heading', {level: 1, name: 'Transactions'})).toBeVisible();
  for (const open of [() => page.goBack(), () => page.reload()]) {
    await open();
    await expect(chart).toHaveAttribute('aria-valuetext', /^8 October/);
    await expect(periodButton).toHaveAccessibleName('Period, October 2026');
    await expect(page).toHaveURL('/?period=2026-10-01&day=2026-10-08');
  }
  await page.goto('/');
  await expect(countedDays).toHaveText('1 – 22 Oct');
  await expectLoaded(page.getByRole('main'));
  await expect(periodButton).toHaveAccessibleName('Period, October 2026');
});

test('a Settings address opened afresh on a wide screen shows its section, and leaving it leads to Home with its figures', async ({
  page,
  bankData,
}) => {
  await bankData(HISTORY);
  await page.goto('/settings/preferences');
  const settings = settingsDialog(page);
  await expect(settings.title('Preferences')).toBeVisible();
  await settings.close.click();
  await expect(home(page).figure).toHaveText('€11.00');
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
    '/trends/categories/SHOPPING?period=2026-10-01',
  );

  await pressKeys(page, 31, 8);
  await expect(home(page).latest).toHaveAccessibleName('Up to 8 Oct');
  const upTo = day('2026-10-01', '2026-10-08');
  for (const [link, href] of [
    [figure, `date=${upTo}`],
    [flow('Income'), `date=${upTo}`],
    [
      categoryRows(page).nth(1).getByRole('link'),
      '/trends/categories/SHOPPING?interval=custom&period=2026-10-01&to=2026-10-08',
    ],
    [home(page).latest.getByRole('link', {name: 'All', exact: true}), `date=${upTo}`],
    [categoryRows(page).nth(5).getByRole('link'), '/trends?period=2026-10-01&day=2026-10-08'],
  ] as const)
    expect(await link.getAttribute('href')).toContain(href);
});

declare global {
  interface Window {
    __sections: Map<string, number[][]>;
  }
}

async function watchSections(page: Page) {
  await page.evaluate(() => {
    window.__sections = new Map();
    const look = () => {
      document.querySelectorAll('main section[aria-label]').forEach((section, index) => {
        const {x, y, width, height} = section.getBoundingClientRect();
        const boxes = window.__sections.get(String(index)) ?? [];
        window.__sections.set(String(index), [...boxes, [x, y, width, height]]);
      });
      requestAnimationFrame(look);
    };
    look();
  });
  return async () => {
    await nextFrames(page);
    const sections = await page.evaluate(() => [...window.__sections]);
    return sections.flatMap(([index, [first, ...rest]]) =>
      rest.flatMap((box) => layoutShifts(first, box).map((shift) => `section ${index}, ${shift}`)),
    );
  };
}

for (const {width, text} of [
  {width: 1440, text: '100%'},
  {width: 1000, text: '150%'},
  {width: 390, text: '100%'},
  {width: 390, text: '150%'},
  {width: 320, text: '150%'},
])
  test(`at ${width}px and ${text} text, no section changes place or height in any frame of a drag from the last day to the first and back, and the transactions are read once it rests`, async ({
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
    const resized = await watchSections(page);
    await page.evaluate(() => window.__placed.clear());
    await home(page).chart.hover();
    await page.mouse.down();
    for (const onDay of [31, 1, 16, 31, 1])
      await page.mouse.move(...(await across(page, onDay)), {steps: 6});
    await page.mouse.up();
    await expect(home(page).chart).toHaveAttribute('aria-valuetext', /^1 October/);
    await expect(home(page).latest).toHaveAccessibleName('Up to 1 Oct');
    await expectLoaded(page.getByRole('main'));
    const isListed = /^(Latest transactions|Up to [^:]+): (li|a|p) /;
    expect((await movedPlaces(page)).filter((what) => !isListed.test(what))).toEqual([]);
    expect(await resized()).toEqual([]);
    expect(asked[asked.length - 1]).toBe('2026-10-01');
    expect(asked.length).toBeLessThan(5);

    const {latest} = home(page);
    const top = () =>
      Promise.all(
        [latest.getByRole('heading'), latest.getByRole('link', {name: 'All', exact: true})].map(
          async (part) => (await boxOf(part)).y,
        ),
      );
    const before = await top();
    for (const {onDay, isEmpty} of [
      {onDay: 4, isEmpty: true},
      {onDay: 8, isEmpty: false},
      {onDay: 9, isEmpty: true},
    ]) {
      await page.mouse.click(...(await across(page, onDay)));
      await expect(latest).toHaveAccessibleName(`Up to ${onDay} Oct`);
      await expect(nothingThatDay(page)).toBeVisible({visible: isEmpty});
      expect(layoutShifts(before, await top())).toEqual([]);
    }
    await page.reload();
    await expect(nothingThatDay(page)).toBeVisible();
    await expectLoaded(page.getByRole('main'));
    expect(layoutShifts(before, await top())).toEqual([]);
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
    await expect(home(page).latest).toHaveAccessibleName('Latest transactions');
    await expectLoaded(page.getByRole('main'));
    const steady = () =>
      Promise.all([balance, section('Upcoming')].map((part) => part.textContent()));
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
      await expect(home(page).latest).toHaveAccessibleName(title);
      expect(await steady()).toEqual(before);
    }
    await page.reload();
    await expect(figure).toHaveText('€70.00');
    await choosePeriod(page, 'Year');
    await expect(more).toHaveAttribute('href', '/trends?interval=year&period=2026-01-01');
    await expect(more).toHaveText('3 more-€23.00');
  });

test('a period before the data starts and one inside a gap say so, hold no categories, and both arrows lead on to the data', async ({
  page,
  bankData,
}) => {
  const {accounts} = HISTORY;
  await bankData({
    ...HISTORY,
    accounts: [
      {...accounts[0], transactionsFetchedThrough: '2026-06-30', transactions: BEFORE_THE_GAP},
      {transactionsFetchedThrough: '2026-11-05', transactions: OCTOBER},
    ],
  });
  await page.goto('/?period=2025-06-01');
  const {delta, figure, nextPeriod, periodButton, previousPeriod, section} = home(page);
  await expect(delta).toHaveText('No data for June 2025');
  await expect(section('By category')).toContainText('Your data starts on 1 April 2026.');
  await expect(home(page).latest).toContainText('Your data starts on 1 April 2026.');
  await expect(previousPeriod).toBeDisabled();
  await nextPeriod.click();
  await expect(periodButton).toHaveAccessibleName('Period, July 2025');

  await page.goto('/?period=2026-08-01');
  await expect(delta).toHaveText('No data for August 2026');
  await expect(section('By category')).toContainText("Your data doesn't cover these days.");
  await expect(home(page).latest).toContainText("Your data doesn't cover these days.");
  await expect(categoryRows(page)).toHaveCount(0);
  await expect(previousPeriod).toBeEnabled();
  await nextPeriod.click();
  await nextPeriod.click();
  await expect(figure).toHaveText('€1,126.00');
});

async function sectionTops(page: Page) {
  const main = page.getByRole('main');
  await expectLoaded(main);
  const from = (await boxOf(home(page).spending)).y;
  return main
    .getByRole('region')
    .evaluateAll((all, top) => all.map((one) => one.getBoundingClientRect().top - top), from);
}

const shareWidths = (page: Page) =>
  home(page)
    .section('By category')
    .locator('[data-share]')
    .evaluateAll((parts) =>
      parts.map((part) => {
        const [, right, , left = right] = getComputedStyle(part).clipPath.match(/[\d.]+(?=%|px)/g)!;
        return 100 - Number(right) - Number(left);
      }),
    );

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
  {categories: 2, rows: 2, last: 'Groceries€19.00'},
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

for (const {width, text} of [
  {width: 1440, text: '100%'},
  {width: 1000, text: '150%'},
  {width: 390, text: '100%'},
  {width: 390, text: '150%'},
  {width: 320, text: '100%'},
])
  test(`at ${width}px and ${text} text, the chart and every section stay in place when the period becomes one with fewer categories, a week or own dates`, async ({
    page,
    bankData,
  }) => {
    test.setTimeout(30_000);
    await bankData(HISTORY);
    await page.setViewportSize({width, height: 900});
    await setTextSize(page, text);
    await page.goto('/?period=2026-10-01');
    await expect(home(page).figure).toHaveText('€1,126.00');
    const places = async () => ({
      sections: await sectionTops(page),
      chart: (await boxOf(home(page).chart)).y - (await boxOf(home(page).spending)).y,
    });
    const october = await places();
    const {countedDays, periodButton, previousPeriod} = home(page);
    await previousPeriod.click();
    await expect(countedDays).toHaveText('1 – 30 Sep');
    expect(layoutShifts(october, await places())).toEqual([]);
    await choosePeriod(page, 'Week', 1);
    await expect(periodButton).toHaveAccessibleName(/^Period, \d/);
    expect(layoutShifts(october, await places())).toEqual([]);
    await chooseDays(page, '2026-09-28', '2026-10-08');
    await expect(countedDays).toHaveText('28 Sep – 8 Oct');
    expect(layoutShifts(october, await places())).toEqual([]);
  });

for (const {width, text} of [
  {width: 1000, text: '150%'},
  {width: 390, text: '100%'},
  {width: 320, text: '100%'},
])
  test(`at ${width}px and ${text} text, the chart on Trends stays in place when the period becomes a week or own dates`, async ({
    page,
    bankData,
  }) => {
    test.setTimeout(20_000);
    await bankData(HISTORY);
    await page.setViewportSize({width, height: 900});
    await setTextSize(page, text);
    await page.goto('/trends?period=2026-10-01');
    const main = page.getByRole('main');
    const top = async () => {
      await expectLoaded(main);
      return (await boxOf(main.getByRole('slider', {name: 'Spending up to and including the day'})))
        .y;
    };
    await expect(
      main.getByRole('slider', {name: 'Spending up to and including the day'}),
    ).toBeVisible();
    const october = await top();
    await choosePeriod(page, 'Week', 1);
    await expect(page).toHaveURL(/interval=week/);
    expect(layoutShifts(october, await top())).toEqual([]);
    await chooseDays(page, '2026-09-28', '2026-10-08');
    await expect(page).toHaveURL(/interval=custom/);
    expect(layoutShifts(october, await top())).toEqual([]);
  });

for (const {width, text} of [
  {width: 1440, text: '100%'},
  {width: 1000, text: '150%'},
  {width: 390, text: '100%'},
  {width: 320, text: '150%'},
])
  test(`at ${width}px and ${text} text, stepping from a month without spending to one with it moves no section`, async ({
    page,
    bankData,
  }) => {
    await bankData(
      bank([
        paid('2026-08-03', '-50.00', 'Example Market', 'GROCERIES'),
        ...['2026-10', '2026-11'].flatMap((month) => [
          paid(`${month}-01`, '-900.00', 'Example Housing', 'HOUSING_AND_UTILITIES'),
          paid(`${month}-02`, '-100.00', 'Example Store', 'SHOPPING'),
          paid(`${month}-03`, '-40.00', 'Example Market', 'GROCERIES'),
        ]),
      ]),
    );
    await page.setViewportSize({width, height: 900});
    await setTextSize(page, text);
    const main = page.getByRole('main');
    const {countedDays, nextPeriod, section} = home(page);
    await page.goto('/');
    await expect(countedDays).toHaveText('1 – 5 Nov');
    await expectLoaded(main);
    await page.goto('/?period=2026-09-01');
    await expect(section('By category')).toContainText('No spending in this period.');
    await expectLoaded(main);
    await page.reload();
    await expect(section('By category')).toContainText('No spending in this period.');
    const september = await sectionTops(page);
    await nextPeriod.click();
    await expect(countedDays).toHaveText('1 – 31 Oct');
    await expect(categoryRows(page)).toHaveCount(3);
    expect(layoutShifts(september, await sectionTops(page))).toEqual([]);
  });
