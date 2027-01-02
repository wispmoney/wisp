import type {Locator, Page, Route} from '@playwright/test';

import {homeBankData, paid, shortHistoryHome} from '../../data/home-bank-data.data';
import {expect, home, test} from '../../fixtures';
import {fulfillError, holdRequests} from '../../utils/api-mocks';
import {setAmountsHidden} from '../../utils/hidden-amounts';
import {
  atLargeText,
  atUsualText,
  boxOf,
  expectLoaded,
  layoutShifts,
  setTextSize,
} from '../../utils/layout';
import {MAIN_CODE, openBeforeCode, openingFrame, takesPlaceOf} from '../../utils/opening';
import {movedPlaces, recordPlaces} from '../../utils/placed';
import {camt053, importStatements, statementFile} from '../../utils/statement-files';
import {chosenAddress, startMonthOn} from '../../utils/trends';

test.use({
  serviceWorkers: 'block',
  timezoneId: 'Europe/Amsterdam',
  viewport: {width: 1440, height: 1000},
});

const november = (day: number) => `2026-11-${String(day).padStart(2, '0')}`;
const noonOn = (date: string) => new Date(`${date}T12:00:00.000Z`);
const homeOn = (day: number) =>
  homeBankData({
    through: november(day),
    november: [
      paid('2026-11-01', '-1200.00', 'Example Housing', 'HOUSING_AND_UTILITIES'),
      paid('2026-11-14', '-400.00', 'Example Store', 'SHOPPING'),
      paid('2026-11-22', '-300.00', 'Example Store', 'SHOPPING'),
    ],
  });

const USUALLY = '€1,993 by 30 Nov';

const endOfLine = (line: Locator) =>
  line.evaluate((path: SVGPathElement) => {
    const plot = path.closest('[role=slider]')!.getBoundingClientRect();
    const {x} = path.getPointAtLength(path.getTotalLength());
    const end = new DOMPoint(x, 0).matrixTransform(path.getScreenCTM()!).x;
    return (end - plot.left) / plot.width;
  });

const pointsOf = (lines: Locator) =>
  lines.evaluateAll((all: SVGPathElement[]) =>
    all.map((line) => {
      const length = line.getTotalLength();
      const matrix = line.getScreenCTM()!;
      return Array.from({length: 600}, (_, step) => {
        const at = line.getPointAtLength((length * step) / 599);
        const {x, y} = new DOMPoint(at.x, at.y).matrixTransform(matrix);
        return {x, y};
      });
    }),
  );

const touchedByLabel = async (chart: Locator) => {
  const {x: left, y: top, width, height} = await boxOf(chart.locator('[data-chart-compared-end]'));
  const [right, bottom] = [left + width, top + height];
  const lines = await pointsOf(chart.locator('svg > path, [data-chart-line]'));
  expect(lines.length, 'the lines looked at').toBeGreaterThan(1);
  const crossed = lines
    .flat()
    .filter(({x, y}) => x >= left - 1 && x <= right + 1 && y >= top - 1 && y <= bottom + 1);
  const overlapped = await chart
    .locator('[data-chart-labels] > *, [data-chart-pin], [data-chart-guide]')
    .evaluateAll(
      (parts, label) =>
        parts
          .filter((part) => {
            const other = part.getBoundingClientRect();
            return (
              getComputedStyle(part).visibility === 'visible' &&
              other.left < label.right &&
              other.right > label.left &&
              other.top < label.bottom &&
              other.bottom > label.top
            );
          })
          .map(({outerHTML}) => outerHTML),
      {left, right, top, bottom},
    );
  return [...crossed, ...overlapped];
};

const besideItsLine = async (usualLine: Locator, usualByTheEnd: Locator) => {
  const {x: left, y: top, width, height} = await boxOf(usualByTheEnd);
  const [line] = await pointsOf(usualLine);
  const along = line.filter(({x}) => x >= left && x <= left + width);
  return Math.min(...along.map(({y}) => Math.max(top - y, y - top - height)));
};

for (const {day, spent} of [
  {day: 1, spent: '€1,200.00'},
  {day: 4, spent: '€1,200.00'},
  {day: 8, spent: '€1,200.00'},
  {day: 15, spent: '€1,600.00'},
])
  test(`on day ${day} of a month the chart covers the whole month, its usual line ends at what a month usually comes to, and no later day can be read`, async ({
    page,
    bankData,
  }) => {
    await bankData(homeOn(day));
    await page.clock.setFixedTime(noonOn(november(day)));
    await page.goto('/');
    const {chart, figure, dayPin, dayByDay, dayTable, usualLine, usualByTheEnd} = home(page);
    await expect(figure).toHaveText(spent);
    await expect(chart.getByText('1 Nov', {exact: true}).first()).toBeVisible();
    await expect(chart.getByText('30 Nov', {exact: true})).toBeVisible();
    await expectLoaded(page);
    expect(await endOfLine(usualLine)).toBeCloseTo(1, 2);
    expect(await endOfLine(home(page).spendingLines)).toBeCloseTo((day - 1) / 29, 2);
    await expect(usualByTheEnd).toHaveText(USUALLY);
    await expect(usualByTheEnd).toBeVisible();
    await expect(chart).toHaveAccessibleDescription(`Usual for the whole period: ${USUALLY}`);
    expect(await touchedByLabel(chart)).toEqual([]);

    await expect(chart).toHaveAttribute('aria-valuemax', String(day));
    const {x, y, width, height} = await boxOf(chart);
    await page.mouse.click(x + width - 2, y + height / 2);
    await expect(dayPin).toHaveText(`${day} Nov`);
    await chart.focus();
    for (const key of ['End', 'ArrowRight', 'PageUp']) await page.keyboard.press(key);
    await expect(chart).toHaveAttribute('aria-valuenow', String(day));
    await dayByDay.click();
    await expect(dayTable.getByRole('row')).toHaveCount(day + 1);
  });

test('on the last day of a month both lines end with the month, and the usual by then is said only above the chart', async ({
  page,
  bankData,
}) => {
  await bankData(homeOn(30));
  await page.clock.setFixedTime(noonOn('2026-11-30'));
  await page.goto('/');
  const {chart, delta, usualLine, usualByTheEnd} = home(page);
  await expect(chart).toHaveAttribute('aria-valuemax', '30');
  await expect(delta).toHaveText('€92.58 less than usual Usual by 30 Nov €1,992.58');
  await expectLoaded(page);
  expect(await endOfLine(usualLine)).toBeCloseTo(1, 2);
  await expect(usualByTheEnd).toHaveCount(0);
});

for (const {width, at, text} of [
  {width: 320, at: atUsualText, text: 'usual'},
  {width: 390, at: atUsualText, text: 'usual'},
  {width: 1000, at: atLargeText, text: '150%'},
])
  test(`at ${width}px and ${text} text, what a month usually comes to stands beside its line, clear of every line and date`, async ({
    page,
    bankData,
  }) => {
    await page.setViewportSize({width, height: 844});
    await bankData(homeOn(4));
    await page.clock.setFixedTime(noonOn(november(4)));
    await page.goto('/');
    const {chart, figure, usualByTheEnd, usualLine} = home(page);
    await expect(figure).toHaveText('€1,200.00');
    await expectLoaded(page);
    await at(page, async () => {
      await expect(usualByTheEnd).toBeVisible();
      expect(await touchedByLabel(chart)).toEqual([]);
      expect(await besideItsLine(usualLine, usualByTheEnd)).toBeLessThan(9);
      const label = await boxOf(usualByTheEnd);
      const plot = await boxOf(chart);
      expect(label.x).toBeGreaterThanOrEqual(plot.x);
      expect(label.x + label.width).toBeLessThanOrEqual(plot.x + plot.width + 0.5);
    });
  });

test('without a usual month the axis still covers the whole month, with the spending line alone', async ({
  page,
  bankData,
}) => {
  await bankData(shortHistoryHome());
  await page.clock.setFixedTime(noonOn('2026-10-20'));
  await page.goto('/');
  const {chart, usualLine, usualByTheEnd} = home(page);
  await expect(chart.getByText('31 Oct', {exact: true})).toBeVisible();
  await expect(usualLine).toHaveCount(0);
  await expect(usualByTheEnd).toHaveCount(0);
});

test('without a clear place on the chart what a month usually comes to is only spoken, and with amounts hidden it is not said at all', async ({
  page,
  bankData,
}) => {
  const data = homeOn(28);
  data.accounts[0].transactions!.push(paid('2026-11-22', '-600.00', 'Example Store', 'SHOPPING'));
  await bankData(data);
  await page.clock.setFixedTime(noonOn('2026-11-28'));
  await page.goto('/');
  const {chart, usualByTheEnd} = home(page);
  await expect(usualByTheEnd).toBeVisible();
  await expectLoaded(page);
  expect(await touchedByLabel(chart)).toEqual([]);
  await page.setViewportSize({width: 320, height: 844});
  await atLargeText(page, async () => {
    await expect(usualByTheEnd).toBeHidden();
    await expect(chart).toHaveAccessibleDescription(`Usual for the whole period: ${USUALLY}`);
  });
  await setAmountsHidden(page);
  await page.reload();
  await expect(chart).toBeVisible();
  await expect(usualByTheEnd).toHaveCount(0);
  await expect(chart).toHaveAccessibleDescription('');
});

const ended = (page: Page) => home(page).spending.getByRole('link', {name: / ended /});

test('in the first week Home says how last month ended, for the chosen accounts, and the line opens that month, which says the same', async ({
  page,
  bankData,
}) => {
  const data = homeOn(4);
  const other = {
    ...data.accounts[0],
    name: 'Savings',
    balance: '10.00',
    transactions: [paid('2026-10-10', '-500.00', 'Example Store', 'SHOPPING')],
  };
  const {bankAccounts} = await bankData({...data, accounts: [...data.accounts, other]});
  await page.clock.setFixedTime(noonOn(november(4)));
  await page.goto('/');
  await expect(ended(page)).toHaveText('October ended €525.50 more than usual');
  const chosen = chosenAddress([bankAccounts[0].id]);
  await page.goto(`/?${chosen}`);
  await expect(ended(page)).toHaveText('October ended €25.50 more than usual');
  await ended(page).click();
  await expect(page).toHaveURL(/period=2026-10-01/);
  await expect(home(page).chosenAccounts).toHaveCount(1);
  await expect(home(page).figure).toHaveText('€2,010.50');
  await expect(home(page).delta).toHaveText('€25.50 more than usual Usual €1,985.00');
  await expect(ended(page)).toHaveCount(0);
  await page.goBack();
  await expect(ended(page)).toBeFocused();
  await setAmountsHidden(page);
  await page.reload();
  await expect(ended(page)).toHaveText('October ended at more than usual');
});

test('the line about last month stays for the first 7 days of the owner’s own month', async ({
  page,
  bankData,
}) => {
  await bankData(homeOn(8));
  for (const [startDay, today, words] of [
    [1, november(7), 'October ended €25.50 more than usual'],
    [1, november(8), undefined],
    [25, '2026-10-31', /^25 Sep – 24 Oct ended €[\d.,]+ (more|less) than usual$/],
    [25, november(1), undefined],
  ] as const) {
    await startMonthOn(page, startDay);
    await page.clock.setFixedTime(noonOn(today));
    await page.goto('/');
    await expect(home(page).flow('Income')).toBeVisible();
    await expectLoaded(page);
    await expect(ended(page)).toHaveText(words ? [words] : []);
  }
});

const since = (data: ReturnType<typeof homeOn>, first: string) => ({
  ...data,
  accounts: data.accounts.map((account) => ({
    ...account,
    transactions: account.transactions!.filter(({bookingDate}) => bookingDate! >= first),
  })),
});

async function expectFrameInPlace(page: Page) {
  const {frame, part} = openingFrame(page);
  const release = await openBeforeCode(page, '/');
  try {
    const section = home(page).section('By category');
    const expectSamePlaces = await takesPlaceOf({section: part('section')}, {section});
    release();
    await expect(frame).toHaveCount(0);
    await expect(section).toContainText('€');
    await expectLoaded(page);
    await expectSamePlaces();
  } finally {
    release();
  }
  await page.unroute(MAIN_CODE);
}

test('without two months before the last one, Home says nothing about how it ended, and the frame of the next visit keeps the same empty line', async ({
  page,
  bankData,
}) => {
  await page.setViewportSize({width: 390, height: 900});
  await bankData(since(homeOn(4), '2026-09-01'));
  await page.clock.setFixedTime(noonOn(november(4)));
  await page.goto('/');
  await expect(home(page).delta).toContainText('than usual');
  await expectLoaded(page);
  await expect(home(page).spending.getByText('October').filter({visible: true})).toHaveCount(0);
  await expect(ended(page)).toHaveCount(0);
  await expectFrameInPlace(page);
});

for (const {what, lastOpen, today} of [
  {what: 'on day 8, after a visit on day 7', lastOpen: november(7), today: november(8)},
  {what: 'on day 2, after a visit on day 8', lastOpen: november(8), today: '2026-12-02'},
])
  test(`${what}, the frame drawn before the app code has the line about last month only if Home has it`, async ({
    page,
    bankData,
  }) => {
    await page.setViewportSize({width: 390, height: 900});
    await bankData(
      homeBankData({
        through: '2026-12-02',
        november: [
          paid('2026-11-01', '-1200.00', 'Example Housing', 'HOUSING_AND_UTILITIES'),
          paid('2026-12-01', '-1200.00', 'Example Housing', 'HOUSING_AND_UTILITIES'),
        ],
      }),
    );
    await page.clock.setFixedTime(noonOn(lastOpen));
    await page.goto('/');
    await expect(home(page).figure).toBeVisible();
    await expectLoaded(page);
    await page.clock.setFixedTime(noonOn(today));
    await expectFrameInPlace(page);
  });

const statement = (days: string[], balance = '900.00') =>
  statementFile(
    `${days[0]}.xml`,
    camt053({
      opening: balance,
      closing: balance,
      entries: days.flatMap((day, index) => [
        {day, amount: `-4${index}.00`, info: 'Example Market'},
        {day, amount: `4${index}.00`, info: 'Example Interest'},
      ]),
    }),
  );

test('a day without data in the running month keeps the line about last month', async ({
  page,
  freshAccount: _account,
}) => {
  await importStatements(page.request, [
    statement(['2026-08-01', '2026-09-05', '2026-10-05', november(1)]),
    statement([november(3), november(4)], '700.00'),
  ]);
  await page.clock.setFixedTime(noonOn(november(4)));
  await page.goto('/');
  await expect(home(page).delta).toContainText('2 Nov');
  await expect(ended(page)).toHaveText(/^October ended .+ usual$/);
});

const PACE = '**/bank-transactions/spending-pace?**';

async function openSlowly(page: Page, url: string) {
  await recordPlaces(page, {grey: true});
  const release = await holdRequests(page, PACE);
  try {
    await page.goto(url);
    await expect.poll(() => release.held.length).toBeGreaterThan(0);
    await expect(home(page).balance).toContainText('€');
    await expect(page.locator('main :is([data-bones], [data-opener-part])').nth(1)).toBeVisible();
  } finally {
    release();
  }
  await expect(ended(page)).toBeVisible();
  await expectLoaded(page);
  return movedPlaces(page);
}

test('after an account with too little history, the line about last month comes into room kept for it with another account chosen', async ({
  page,
  bankData,
}) => {
  await page.setViewportSize({width: 390, height: 900});
  const data = homeOn(4);
  const recent = {
    ...data.accounts[0],
    name: 'Savings',
    balance: '10.00',
    transactions: [
      paid('2026-10-10', '-500.00', 'Example Store', 'SHOPPING'),
      paid('2026-11-02', '-20.00', 'Example Store', 'SHOPPING'),
    ],
  };
  const {bankAccounts} = await bankData({...data, accounts: [...data.accounts, recent]});
  await page.clock.setFixedTime(noonOn(november(4)));
  const [main, short] = bankAccounts.map(({id}) => `/?${chosenAddress([id])}`);
  await page.goto(short);
  await expect(home(page).figure).toHaveText('€20.00');
  await expectLoaded(page);
  await expect(ended(page)).toHaveCount(0);
  expect(await openSlowly(page, main)).toEqual([]);
});

test('older history imported after a visit without the line about last month brings it into room kept for it', async ({
  page,
  freshAccount: _account,
}) => {
  await page.setViewportSize({width: 390, height: 900});
  await importStatements(page.request, [statement(['2026-09-01', '2026-10-05', november(4)])]);
  await page.clock.setFixedTime(noonOn(november(4)));
  await page.goto('/');
  await expect(home(page).delta).toContainText('usual');
  await expectLoaded(page);
  await expect(ended(page)).toHaveCount(0);
  await importStatements(page.request, [statement(['2026-07-01', '2026-08-31'])]);
  expect(await openSlowly(page, '/')).toEqual([]);
});

const OCTOBER = {
  startDay: 1,
  today: november(4),
  start: '2026-10-01',
  name: 'October',
  currency: 'EUR',
};
const FROM_25TH = {
  startDay: 25,
  today: '2026-10-28',
  start: '2026-09-25',
  name: '25 Sep – 24 Oct',
  currency: 'SEK',
};

for (const {width, text, startDay, today, start, name, currency} of [
  {width: 320, text: '100%', ...OCTOBER},
  {width: 320, text: '150%', ...FROM_25TH},
  {width: 1440, text: '100%', ...OCTOBER},
])
  for (const {what, then, said} of [
    {what: 'arrives', then: undefined, said: / ended .+ (more|less) than usual$/},
    {
      what: 'fails',
      then: (route: Route) => fulfillError(route, 429),
      said: /^Couldn't load how .+ ended$/,
    },
  ])
    test(`at ${width}px and ${text} text nothing moves when the line about last month ${what}`, async ({
      page,
      bankData,
    }) => {
      await page.setViewportSize({width, height: 900});
      await setTextSize(page, text);
      const data = homeOn(4);
      data.accounts[0].currency = currency;
      for (const row of data.accounts[0].transactions!)
        Object.assign(row, {currency, amount: (Number(row.amount) * 100).toFixed(2)});
      await bankData(data);
      await startMonthOn(page, startDay);
      await page.clock.setFixedTime(noonOn(today));
      const {figure, section, spending} = home(page);
      const release = await holdRequests(page, new RegExp(`/spending-pace\\?.*${start}`), {then});
      let before: Awaited<ReturnType<typeof boxOf>>;
      try {
        await page.goto('/');
        await expect(figure).toBeVisible();
        await expect(section('By category')).toBeVisible();
        await expectLoaded(section('By category'));
        before = await boxOf(section('By category'));
      } finally {
        release();
      }
      await expect(spending.getByText(said).filter({visible: true})).toContainText(name);
      await expectLoaded(page);
      expect(layoutShifts(before.y, (await boxOf(section('By category'))).y)).toEqual([]);
    });

for (const {width, at, text} of [
  {width: 320, at: atUsualText, text: 'usual'},
  {width: 320, at: atLargeText, text: '150%'},
  {width: 390, at: atUsualText, text: 'usual'},
  {width: 1000, at: atLargeText, text: '150%'},
])
  test(`at ${width}px and ${text} text the usual by the day read stands whole in one place while days are read, also with a large amount`, async ({
    page,
    bankData,
  }) => {
    await page.setViewportSize({width, height: 900});
    const data = homeOn(15);
    for (const row of data.accounts[0].transactions!)
      row.amount = (Number(row.amount) * 100).toFixed(2);
    await bankData(data);
    await page.clock.setFixedTime(noonOn(november(15)));
    await page.goto('/');
    const {chart, delta} = home(page);
    await expect(delta).toContainText(/Usual by 15 Nov €1\d\d,\d{3}\.\d\d\s*$/);
    await expectLoaded(page);
    await at(page, async () => {
      const key = delta.getByText(/^Usual by /);
      const places = async () => {
        const [line, words, plot] = await Promise.all([delta, key, chart].map(boxOf));
        expect(words.x + words.width).toBeLessThanOrEqual(line.x + line.width + 1);
        return [words.y, plot.y];
      };
      await chart.focus();
      const before = await places();
      const {height} = await boxOf(key);
      for (let day = 14; day > 0; day--) {
        await page.keyboard.press('ArrowLeft');
        await expect(key).toHaveText(new RegExp(`^Usual by ${day} Nov €`));
        expect(layoutShifts(before, await places()), `${day} Nov`).toEqual([]);
        expect((await boxOf(key)).height).toBeCloseTo(height, 0);
      }
    });
  });
