import type {Locator, Page, Request} from '@playwright/test';
import type {ErrorTrackingConfig, RecurringSeries} from '@wisp/contracts';

import {
  SLOW_BANK,
  mockRecurringPage,
  recurringLists,
  recurringSeries,
  worstCaseRecurring,
} from '../../data/recurring.data';
import {expect, test} from '../../fixtures';
import {
  errorReply,
  failChunkLoad,
  holdRequests,
  loseConnection,
  mockApi,
  outsideService,
} from '../../utils/api-mocks';
import {documentRequests} from '../../utils/documents';
import {
  animationsSettled,
  atLargeText,
  atUsualText,
  boxOf,
  expectLoaded,
  expectNoHorizontalOverflow,
  layoutShifts,
} from '../../utils/layout';
import {countAfterToasts} from '../../utils/toasts';
import {
  calendar,
  calendarDay,
  cancelSwitch,
  closeButton,
  detail,
  doneThisMonth,
  figureOf,
  leftThisMonth,
  paymentChart,
  row,
  section,
} from '../../utils/upcoming';

test.use({
  timezoneId: 'Europe/Amsterdam',
  serviceWorkers: 'block',
  storageState: {cookies: [], origins: []},
});

const TODAY = '2026-10-15';
const LISTS = '**/recurring-series?**';
const EXPECTED = '**/recurring-series/expected?**';
const PAYMENTS = '**/bank-transactions?**';

const bill = (
  index: number,
  name: string,
  date: string,
  overrides: Partial<RecurringSeries> & {amount?: string | null} = {},
) => {
  const {amount = '30.00', ...rest} = overrides;
  const late = date < TODAY;
  const due = {paid: [], due: [{date, amount, late}]};
  const none = {paid: [], due: []};
  const isThisMonth = date < '2026-11-01';
  return recurringSeries({
    key: index.toString(16).padStart(32, 'd'),
    name,
    nextExpectedDate: date,
    anchorDay: Number(date.slice(8)),
    typicalAmount: amount ?? '30.00',
    latestAmount: amount ?? '30.00',
    monthlyEquivalent: amount,
    flags: late ? ['LATE'] : [],
    thisMonth: isThisMonth ? due : none,
    nextMonth: isThisMonth ? none : due,
    ...rest,
  });
};

const PHONE = bill(1, 'Example Phone', '2026-10-20');
const ENERGY = bill(2, 'Example Energy', '2026-09-24');
const WATER = bill(3, 'Example Water', '2026-10-12', {amount: '45.50'});

type Word = {text: string; parent: HTMLElement; box: DOMRect};
declare global {
  interface Window {
    wordsIn: (root: Node) => Word[];
  }
}

test.beforeEach(async ({page}) => {
  await page.clock.setFixedTime(new Date(`${TODAY}T10:00:00Z`));
  await page.addInitScript(() => {
    window.wordsIn = (root) => {
      const words: Word[] = [];
      const texts = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      for (let node = texts.nextNode(); node; node = texts.nextNode()) {
        const parent = node.parentElement;
        const text = node.textContent?.trim();
        if (!text || !parent || parent.closest('.sr-only')) continue;
        if (!parent.checkVisibility({visibilityProperty: true})) continue;
        const range = document.createRange();
        range.selectNodeContents(node);
        words.push({text, parent, box: range.getBoundingClientRect()});
      }
      return words;
    };
  });
});

test('while a late day is chosen, each late payment stands once: under the day, or under Late for the others', async ({
  page,
}) => {
  await page.setViewportSize({width: 1280, height: 844});
  await mockRecurringPage(page, recurringLists([ENERGY, WATER, PHONE]));
  await page.goto('/upcoming');
  const late = section(page, 'Late');
  await expect(late).toContainText('€75.50');
  await calendarDay(page, '2026-09-24').click();
  const chosen = section(page, 'Thursday 24 September');
  await expect(chosen).toContainText('€30.00');
  await expect(row(page, 'Example Energy')).toHaveCount(1);
  await expect(row(chosen, 'Example Energy')).toContainText('21 days late');
  await expect(late.getByRole('listitem')).toHaveCount(1);
  await expect(late.locator('[data-group-heading]')).toHaveText('Late€45.50');
  expect((await boxOf(late)).y).toBeLessThan((await boxOf(chosen)).y);
  await chosen.getByRole('button', {name: 'All dates'}).click();
  await expect(late.getByRole('listitem')).toHaveCount(2);

  await mockRecurringPage(page, recurringLists([ENERGY, PHONE]));
  await page.goto('/upcoming?day=2026-09-24');
  await expect(row(chosen, 'Example Energy')).toBeVisible();
  await expect(late).toHaveCount(0);
});

for (const {width, height, today, weeks} of [
  {width: 390, height: 844, today: TODAY, weeks: 5},
  {width: 412, height: 860, today: '2026-10-18', weeks: 6},
])
  test(`at ${width}px the calendar starts with this week, and a bill late from an earlier week is first under its ${weeks} weeks`, async ({
    page,
  }) => {
    await page.setViewportSize({width, height});
    await page.clock.setFixedTime(new Date(`${today}T10:00:00Z`));
    await mockRecurringPage(page, recurringLists([ENERGY, PHONE]));
    await page.goto('/upcoming');
    const late = section(page, 'Late');
    const days = calendar(page).getByRole('button');
    await expect(days).toHaveCount(weeks * 7);
    await expect(days.first()).toHaveAttribute('data-day', '2026-10-12');
    await expect(page.locator('main section[aria-label]:has(> ul)').first()).toHaveAccessibleName(
      'Late',
    );
    const [first, dock] = [
      await boxOf(row(late, 'Example Energy')),
      await boxOf(page.getByRole('navigation').filter({visible: true})),
    ];
    expect(first.y + first.height).toBeLessThanOrEqual(dock.y);
  });

test('on a phone, All dates after a late day of an earlier week brings Late back and focuses the next payment day', async ({
  page,
}) => {
  await page.setViewportSize({width: 390, height: 844});
  await mockRecurringPage(page, recurringLists([ENERGY, PHONE]));
  await page.goto('/upcoming?day=2026-09-24');
  const chosen = section(page, 'Thursday 24 September');
  await expect(row(chosen, 'Example Energy')).toBeVisible();
  await chosen.getByRole('button', {name: 'All dates'}).click();
  await expect(section(page, 'Late')).toBeVisible();
  await expect(calendarDay(page, '2026-10-20')).toBeFocused();
});

const recordReadable = (page: Page) =>
  page.addInitScript(() => {
    const seen = new Map<string, string[]>();
    Object.assign(window, {readable: seen});
    const look = () => {
      const counts = new Map<string, number>();
      for (const {text, parent, box} of window.wordsIn(document)) {
        if (!parent.closest('main') || parent.closest('h1')) continue;
        const day = parent.closest<HTMLElement>('[data-day]')?.dataset.day ?? '';
        const nth = (counts.get(day + text) ?? 0) + 1;
        counts.set(day + text, nth);
        const name = `${day} ${text} ${nth}`;
        const places = seen.get(name) ?? [];
        const place = `${Math.round(box.x)},${Math.round(box.y)}`;
        if (places[places.length - 1] !== place) seen.set(name, [...places, place]);
      }
      requestAnimationFrame(look);
    };
    requestAnimationFrame(look);
  });

const movedTexts = (page: Page) =>
  page.evaluate(() =>
    [...(window as unknown as {readable: Map<string, string[]>}).readable]
      .filter(([, places]) => {
        const across = places.map((place) => place.split(',').map(Number));
        return [0, 1].some((axis) => {
          const values = across.map((place) => place[axis]);
          return Math.max(...values) - Math.min(...values) > 1;
        });
      })
      .map(([name, places]) => `${name}: ${places.join(' ')}`),
  );

for (const {width, visits, wait, title, search = ''} of [
  {width: 1440, visits: [[ENERGY, PHONE], [PHONE]], wait: 0, title: 'a late bill, then paid'},
  {width: 390, visits: [[ENERGY, PHONE], [PHONE]], wait: 0, title: 'a late bill, then paid'},
  {
    width: 1440,
    visits: [[PHONE], [ENERGY, PHONE]],
    wait: 3000,
    title: 'after 3 seconds each, nothing late, then an older late bill',
  },
  ...[390, 1440].map((width) => ({
    width,
    visits: [[ENERGY, PHONE]],
    wait: 0,
    title: 'a chosen day',
    search: '?day=2026-10-20',
  })),
])
  test(`the calendar waits for the payments and no words move at ${width}px: ${title}`, async ({
    page,
  }) => {
    test.slow();
    await page.setViewportSize({width, height: 900});
    await recordReadable(page);
    for (const bills of visits) {
      await mockRecurringPage(page, recurringLists(bills));
      const release = await holdRequests(page, EXPECTED, {times: 1});
      const today = calendarDay(page, TODAY)
        .getByText(/^(Today|15)$/)
        .filter({visible: true})
        .last();
      try {
        await page.goto(`/upcoming${search}`);
        await expect(page.getByRole('status', {name: 'Loading recurring payments'})).toBeVisible();
        await page.evaluate(async (ms) => {
          await document.fonts.ready;
          await new Promise((resolve) => setTimeout(resolve, ms));
        }, wait);
        await expect(today).toBeHidden();
      } finally {
        release();
      }
      await expect(section(page, 'Tuesday 20 October')).toBeVisible();
      await expect(section(page, 'Late')).toHaveCount(bills.length - 1);
      await expect(today).toBeVisible();
      expect(await movedTexts(page)).toEqual([]);
    }
  });

for (const width of [320, 390, 1000])
  test(`at ${width}px and large text, the calendar stays put while loading and between ten payments and one bill`, async ({
    page,
  }) => {
    await page.setViewportSize({width, height: 900});
    const payments = Array.from({length: 10}, (_, index) =>
      bill(60 + index, `Example Income ${index}`, `2026-10-${16 + index}`, {direction: 'INCOME'}),
    );
    await mockRecurringPage(page, recurringLists([PHONE], payments));
    const release = await holdRequests(page, EXPECTED, {times: 1});
    await page.goto('/upcoming?kind=income');
    await atLargeText(page, async () => {
      const top = async () => (await boxOf(calendar(page))).y;
      let waiting;
      try {
        await expect(page.getByRole('status', {name: 'Loading recurring payments'})).toBeVisible();
        waiting = await top();
      } finally {
        release();
      }
      await expect(figureOf(page)).toContainText('10 payments in the next 30 days');
      expect(await top()).toBeCloseTo(waiting, 0);
      await page.getByRole('tab', {name: 'Bills'}).click();
      await expect(figureOf(page)).toContainText('1 bill in the next 30 days');
      expect(await top()).toBeCloseTo(waiting, 0);
    });
  });

for (const width of [320, 390, 1000, 1440])
  test(`at ${width}px every day's box has one size, whatever it holds`, async ({page}) => {
    await page.setViewportSize({width, height: 900});
    const sameDay = [31, 32, 33].map((index) =>
      bill(index, `Example Bill ${index}`, '2026-10-20', {amount: '1234.56'}),
    );
    await mockRecurringPage(page, recurringLists([ENERGY, WATER, PHONE, ...sameDay]));
    const release = await holdRequests(page, EXPECTED, {times: 1});
    await page.goto('/upcoming');
    const sizes = async () => {
      const all = await calendar(page)
        .getByRole('button', {includeHidden: true})
        .evaluateAll((days) => days.map((day) => day.getBoundingClientRect().toJSON() as DOMRect));
      const [first] = all;
      const others = all.filter(
        (day) =>
          Math.abs(day.width - first.width) > 0.2 || Math.abs(day.height - first.height) > 0.2,
      );
      return {height: Math.round(first.height), others};
    };
    let waiting;
    try {
      await expect(page.getByRole('status', {name: 'Loading recurring payments'})).toBeVisible();
      waiting = await sizes();
      expect(waiting.others).toEqual([]);
    } finally {
      release();
    }
    const busiest = calendarDay(page, '2026-10-20');
    await expect(busiest).toBeEnabled();
    expect(await sizes()).toEqual(waiting);
    await busiest.click();
    await expect(busiest).toHaveAttribute('aria-pressed', 'true');
    await expect(section(page, 'Tuesday 20 October').locator('[data-group-heading]')).toHaveText(
      'Tuesday 20 October€3,733.68All dates',
    );
    await expect.poll(sizes).toEqual(waiting);
    await atLargeText(page, async () => {
      const large = await sizes();
      expect(large.others).toEqual([]);
      await page.getByText('Income', {exact: true}).click();
      await expect(busiest).toBeDisabled();
      expect(await sizes()).toEqual(large);
    });
  });

test('after a refresh, a bill just paid moves to Paid only once the next 30 days are read too', async ({
  page,
}) => {
  const today = bill(5, 'Example Gym', TODAY, {amount: '19.00'});
  await mockRecurringPage(page, recurringLists([today, PHONE]));
  await page.goto('/upcoming');
  await expect(row(section(page, 'Today'), 'Example Gym')).toBeVisible();

  const paid = {
    ...today,
    thisMonth: {paid: [{date: TODAY, amount: '19.00'}], due: []},
    nextMonth: {paid: [], due: [{date: '2026-11-15', amount: '19.00', late: false}]},
  };
  await mockRecurringPage(page, recurringLists([paid, PHONE]));
  const refresh = async () => {
    await page.context().setOffline(true);
    const lists = page.waitForResponse(LISTS);
    await page.context().setOffline(false);
    await (await lists).finished();
  };
  const expectOldPair = async () => {
    await expect(row(section(page, 'Today'), 'Example Gym')).toBeVisible();
    await expect(page.getByRole('button', {name: /^Paid in October/})).toHaveCount(0);
    await expect(leftThisMonth(page)).toHaveText('Left to pay in October€49.00');
  };
  const release = await holdRequests(page, EXPECTED, {
    times: 1,
    then: (route) => route.fulfill({status: 429}),
  });
  const refused = page.waitForResponse((response) => response.status() === 429);
  try {
    await refresh();
    await expect.poll(() => release.held.length).toBe(1);
    await expectOldPair();
  } finally {
    release();
  }
  await refused;
  await expectOldPair();

  await refresh();
  await expect(page.getByRole('button', {name: /^Paid in October/})).toBeVisible();
  await expect(section(page, 'Today')).toHaveCount(0);
  await expect(leftThisMonth(page)).toHaveText('Left to pay in October€30.00');
  await expect(doneThisMonth(page)).toHaveText('Paid in October€19.00');
});

test('a group whose payments are not converted yet names no total', async ({page}) => {
  const abroad = ['Example Hosting', 'Example Storage'].map((name, index) =>
    bill(6 + index, name, '2026-10-12', {amount: null, currency: 'USD'}),
  );
  await mockRecurringPage(page, recurringLists([...abroad, PHONE]));
  await page.goto('/upcoming');
  const late = section(page, 'Late');
  await expect(row(late, 'Example Hosting')).toBeVisible();
  await expect(late.locator('[data-group-heading]')).toHaveText('Late');
  await calendarDay(page, '2026-10-12').click();
  await expect(section(page, 'Monday 12 October').locator('[data-group-heading]')).toHaveText(
    'Monday 12 OctoberAll dates',
  );
});

for (const [currency, rate] of [
  ['EUR', 1],
  ['SEK', 11],
  ['HUF', 350],
] as const)
  test(`the calendar cuts no ${currency} amount and no day, whatever room its days have`, async ({
    page,
  }) => {
    test.slow();
    const amounts = [30, 77.5, 1234.56, 12249.36, 123456.78];
    const days = ['2026-10-20', '2026-10-22', '2026-10-28', '2026-11-05', '2026-11-12'];
    const lists = recurringLists(
      amounts.map((amount, index) =>
        bill(20 + index, `Example Bill ${index + 1}`, days[index], {
          amount: (amount * rate).toFixed(2),
          currency,
        }),
      ),
    );
    for (const list of [lists.expenses, lists.income]) list.baseCurrency = currency;
    await mockRecurringPage(page, lists);
    const cut = () =>
      calendar(page)
        .locator('button')
        .evaluateAll((all) =>
          all.flatMap((day) => {
            const {left, right} = day.getBoundingClientRect();
            return window
              .wordsIn(day)
              .filter(({box}) => box.left < left - 1 || box.right > right + 1)
              .map(({text}) => `${day.dataset.day} ${text}`);
          }),
        );
    await page.clock.setFixedTime(new Date('2026-11-01T10:00:00Z'));
    for (const at of [atUsualText, atLargeText])
      for (const width of [1000, 1024, 1200, 1440, 390, 320]) {
        await page.setViewportSize({width, height: 900});
        await page.goto('/upcoming');
        await at(page, async () => {
          await expect(calendarDay(page, '2026-11-12')).toBeEnabled();
          await expect.poll(cut, `${width}px`).toEqual([]);
          const words = width < 1000 ? [/^(Today|1)$/] : ['Today', /^1( Nov)?$/, /Nov$/];
          for (const word of words)
            await expect(
              calendarDay(page, '2026-11-01')
                .getByText(word, {exact: true})
                .filter({visible: true})
                .last(),
            ).toBeInViewport({ratio: 0.9});
        });
      }
    await expect(calendarDay(page, '2026-11-12')).toHaveAccessibleName(
      new RegExp(
        `Thursday 12 November, 1 payment, .*${(123456.78 * rate).toLocaleString('en-US')}`,
      ),
    );
  });

for (const {width, at} of [
  {width: 390, at: atUsualText},
  {width: 390, at: atLargeText},
  {width: 320, at: atUsualText},
  {width: 320, at: atLargeText},
])
  test(`at ${width}px${at === atLargeText ? ' and large text' : ''}, late rows say how late they are and the month's two lines keep their amounts whole`, async ({
    page,
  }) => {
    await page.setViewportSize({width, height: 900});
    await mockRecurringPage(
      page,
      recurringLists([
        {
          ...WATER,
          amountKind: 'VARIABLE',
          amountRange: {low: '1987.00', high: '12534.00'},
        },
        {...ENERGY, priceChange: {amount: '112.50', since: '2026-09-02'}},
        bill(7, 'Example Rent', '2026-10-03', {flags: ['LATE', 'HIGHER_THAN_USUAL']}),
        {
          ...PHONE,
          thisMonth: {
            paid: [{date: '2026-10-01', amount: '12345.67'}],
            due: [{date: '2026-10-20', amount: '12345.67', late: false}],
          },
        },
      ]),
    );
    const release = await holdRequests(page, EXPECTED);
    await page.goto('/upcoming');
    await at(page, async () => {
      await expect(page.getByRole('status', {name: 'Loading recurring payments'})).toBeVisible();
      await page.evaluate(() => document.fonts.ready);
      const before = (await boxOf(calendar(page))).y;
      release();
      const late = section(page, 'Late');
      await expect(late.getByRole('listitem')).toHaveCount(3);
      expect((await boxOf(calendar(page))).y).toBeCloseTo(before, 0);
      const isWhole = (scope: Locator, words: RegExp) =>
        scope.evaluateAll(
          (all, source) =>
            all.flatMap((one) =>
              window
                .wordsIn(one)
                .filter(({text}) => new RegExp(source).test(text))
                .map(({parent, box}) => {
                  for (
                    let around: Element | null = parent;
                    around && around !== one;
                    around = around.parentElement
                  ) {
                    if (getComputedStyle(around).overflowX === 'visible') continue;
                    const edge = around.getBoundingClientRect();
                    const isInside =
                      box.right <= edge.right + 1 &&
                      box.left >= edge.left - 1 &&
                      box.top >= edge.top - 3 &&
                      box.bottom <= edge.bottom + 3;
                    if (!isInside) return false;
                  }
                  return true;
                }),
            ),
          words.source,
        );
      expect(await isWhole(late.getByRole('listitem'), /days late$/)).toEqual([true, true, true]);
      for (const line of [leftThisMonth(page), doneThisMonth(page)])
        expect(await isWhole(line, /€/)).toEqual([true]);
    });
  });

test('the line beside the calendar runs down the whole calendar, whatever the list holds', async ({
  page,
}) => {
  await page.setViewportSize({width: 1280, height: 900});
  await mockRecurringPage(page, recurringLists([ENERGY, PHONE]));
  await page.goto('/upcoming');
  const side = page.getByRole('complementary', {name: 'Coming up'}).locator('..');
  for (const day of ['2026-10-20', '2026-09-24']) {
    await calendarDay(page, day).click();
    await expect(page).toHaveURL(new RegExp(`day=${day}`));
    const [line, days] = [await boxOf(side), await boxOf(calendar(page))];
    expect(line.y + line.height).toBeGreaterThanOrEqual(days.y + days.height);
  }
});

test('a failed read of the lists alone says so in All recurring too', async ({page}) => {
  await mockRecurringPage(page, recurringLists([PHONE]));
  await errorReply(page, LISTS, {status: 429});
  await page.goto('/upcoming?view=all');
  await expect(page.getByText("Couldn't load recurring payments")).toBeVisible();
  await expect(page.getByRole('button', {name: 'Back', exact: true})).toBeVisible();
});

async function amountTop(line: Locator, amount: string) {
  const [figure, whole] = [await boxOf(line.getByText(amount)), await boxOf(line)];
  return Math.round(figure.y - whole.y);
}

for (const width of [390, 1440])
  test(`at ${width}px, a late row's amount stands as high as in any row, unless a price hint stands under it`, async ({
    page,
  }) => {
    await page.setViewportSize({width, height: 900});
    const plain = bill(7, 'Example Rent', '2026-10-03');
    const hinted = bill(8, 'Example Gym', '2026-10-04', {flags: ['LATE', 'HIGHER_THAN_USUAL']});
    await mockRecurringPage(page, recurringLists([plain, hinted, PHONE]));
    await page.goto('/upcoming');
    const topIn = (name: string) => amountTop(row(page, name), '€30.00');
    await expect(row(page, 'Example Gym').getByText('Higher than usual')).toBeVisible();
    expect(await topIn('Example Rent')).toBe(await topIn('Example Phone'));
    expect(await topIn('Example Gym')).toBeLessThan(await topIn('Example Phone'));
  });

for (const {width, isUnder} of [
  {width: 390, isUnder: false},
  {width: 320, isUnder: true},
])
  test(`at ${width}px, a late row keeps its whole line ${isUnder ? 'under' : 'beside'} the amount, and a price hint without room is only spoken`, async ({
    page,
  }) => {
    await page.setViewportSize({width, height: 900});
    const ranged = bill(3, 'Example Water', '2026-09-24', {
      amount: '45.50',
      amountKind: 'VARIABLE',
      amountRange: {low: '19870000.00', high: '125340000.00'},
    });
    await mockRecurringPage(page, recurringLists([ranged, PHONE]));
    await page.goto('/upcoming');
    const late = row(section(page, 'Late'), 'Example Water');
    const line = late.getByText('Expected 24 Sep · 21 days late');
    await expect(line).toBeInViewport({ratio: 0.9});
    expect((await boxOf(line)).width).toBeGreaterThan(100);
    await expect(late.getByRole('button').first()).toHaveAccessibleName(/€19,870,000–€125,340,000/);
    await expect(late.getByText('€19,870,000–€125,340,000')).not.toBeInViewport({ratio: 0.1});
    const [amount, words] = [await boxOf(late.getByText('about €46')), await boxOf(line)];
    expect(amount.y + amount.height <= words.y + 1).toBe(isUnder);
  });

test('a price hint that gets short enough in a refresh shows', async ({page}) => {
  await page.setViewportSize({width: 390, height: 900});
  const ranged = (low: string, high: string) =>
    recurringLists([{...ENERGY, amountRange: {low, high}}, PHONE]);
  await mockRecurringPage(page, ranged('19870000.00', '125340000.00'));
  await page.goto('/upcoming');
  const late = row(section(page, 'Late'), 'Example Energy');
  const tooLong = late.getByText('€19,870,000–€125,340,000');
  await expect(tooLong).toBeAttached();
  await expect(tooLong).not.toBeInViewport({ratio: 0.1});

  await mockRecurringPage(page, ranged('20.00', '40.00'));
  await page.context().setOffline(true);
  await page.context().setOffline(false);
  await expect(late.getByText('€20–€40')).toBeInViewport({ratio: 0.9});
});

for (const [kind, series] of [
  ['with one price', {}],
  ['with changing amounts', {amountKind: 'VARIABLE'}],
  ['with changing amounts and one payment', {amountKind: 'VARIABLE', transactionCount: 1}],
] as const)
  test(`the payments of a bill ${kind} that fail to load say so once, and load after Try again`, async ({
    page,
  }) => {
    await mockRecurringPage(
      page,
      recurringLists([
        bill(1, 'Example Phone', '2026-10-20', {
          ...series,
          amountRange: {low: '20.00', high: '40.00'},
        }),
      ]),
    );
    let isGone = true;
    await errorReply(page, PAYMENTS, {
      when: () => isGone,
      status: 404,
      body: {statusCode: 404, message: 'Recurring payment not found.'},
    });
    await page.goto('/upcoming');
    await row(page, 'Example Phone').getByRole('button').click();
    const failed = page.getByText(/^Couldn't load (payments|the chart)/);
    await expect(failed).toBeVisible();
    expect(await countAfterToasts(page, failed)).toBe(1);
    isGone = false;
    await detail(page).getByRole('button', {name: 'Try again'}).click();
    await expect(detail(page).getByRole('list', {name: 'Payments to Example Phone'})).toBeVisible();
    await expect(failed).toHaveCount(0);
  });

const COVERAGE = '**/bank-connections/coverage?**';
const BANKS = '**/bank-connections';

for (const {text, size, first, last} of [
  {text: atUsualText, size: 'usual', first: COVERAGE, last: BANKS},
  {text: atLargeText, size: 'large', first: BANKS, last: COVERAGE},
])
  test(`at 320px with ${size} text, a bill waiting for its bank shows its facts, with the bank's whole name, once that is known`, async ({
    page,
  }) => {
    await page.setViewportSize({width: 320, height: 900});
    await mockRecurringPage(page, worstCaseRecurring());
    const releaseFirst = await holdRequests(page, first);
    const releaseLast = await holdRequests(page, last);
    try {
      await page.goto('/upcoming');
      await row(page, 'ExampleWasserversorgungs').first().getByRole('button').click();
      const waiting = detail(page).getByRole('status', {name: 'Loading details'});
      await expect(waiting).toBeAttached();
      await expect(cancelSwitch(page)).toHaveCount(0);
      const answered = page.waitForResponse(first);
      releaseFirst();
      await (await answered).finished();
      await text(page, async () => {
        const facts = detail(page).locator('[data-facts]');
        expect(await countAfterToasts(page, facts)).toBe(0);
        releaseLast();
        const said = facts
          .getByText(`No data yet from ${SLOW_BANK}`, {exact: true})
          .filter({visible: true});
        await expect(said).toBeVisible();
        const isWhole = await said.evaluate((element) => {
          const words = document.createRange();
          words.selectNodeContents(element);
          const room = element.closest('[data-facts]')!.getBoundingClientRect();
          return [...words.getClientRects()].every(
            ({left, right, bottom}) =>
              left >= room.left && right <= room.right && bottom <= room.bottom,
          );
        });
        expect(isWhole).toBe(true);
        await expect(waiting).toHaveCount(0);
        await expect(cancelSwitch(page)).toBeVisible();
        await expectNoHorizontalOverflow(page);
      });
    } finally {
      releaseFirst();
      releaseLast();
    }
  });

const PANEL = '**/assets/series-panel-content-*.js';
const isPageUrl = (url: URL) => url.pathname === '/upcoming';
const isPageAsked = (request: Request) =>
  request.method() === 'HEAD' && isPageUrl(new URL(request.url()));
const VARYING = bill(1, 'Example Phone', '2026-10-20', {
  amountKind: 'VARIABLE',
  amountRange: {low: '20.00', high: '40.00'},
});

for (const width of [390, 1440]) {
  test(`at ${width}px a payment pressed early opens with its details and the focus in it, and its chart comes into its own room`, async ({
    page,
  }) => {
    await page.setViewportSize({width, height: 844});
    await mockRecurringPage(page, recurringLists([VARYING]));
    const release = await holdRequests(page, PANEL);
    await page.goto('/upcoming');
    await row(page, 'Example Phone').getByRole('button').click();
    const panel = detail(page);
    const usually = panel.locator('[data-facts]').getByText('Usually').filter({visible: true});
    let before;
    try {
      await expect(panel).toContainText('Next payment');
      await expect(panel.getByRole('status', {name: 'Loading payments'})).toBeHidden();
      await expect(panel.getByText('Loading payments chart')).toBeAttached();
      await expect
        .poll(() => panel.evaluate((shown) => shown.contains(document.activeElement)))
        .toBe(true);
      await expectLoaded(panel);
      await animationsSettled(panel);
      before = await boxOf(usually);
      await closeButton(page).focus();
    } finally {
      release();
    }
    await expect(paymentChart(page)).toBeVisible();
    expect(layoutShifts(before, await boxOf(usually))).toEqual([]);
    await expect(closeButton(page)).toBeFocused();
    await closeButton(page).click();
    await expect(panel).toBeHidden();
    await expect(row(page, 'Example Phone').getByRole('button')).toBeFocused();
  });

  test(`at ${width}px a chart whose code fails leaves the page and the payment usable, and says so with Try again once a payment is opened`, async ({
    page,
  }) => {
    await page.setViewportSize({width, height: 844});
    await mockRecurringPage(page, recurringLists([VARYING]));
    await mockApi<ErrorTrackingConfig>(page, '**/error-tracking', {
      dsn: 'https://e2e0web0key@errors.example.test/2',
    });
    const reports: string[] = [];
    await outsideService(page, 'https://errors.example.test/**', async (route) => {
      reports.push(route.request().postData() ?? '');
      await route.fulfill({status: 200});
    });
    const documents = documentRequests(page);
    await failChunkLoad(page, PANEL);
    await loseConnection(page, isPageUrl, {method: 'HEAD'});
    const failed = page.waitForResponse(PANEL);
    await page.goto('/upcoming');
    await failed;
    await calendarDay(page, '2026-10-20').click();
    await expect(section(page, 'Tuesday 20 October')).toBeVisible();
    await row(page, 'Example Phone').getByRole('button').click();
    const panel = detail(page);
    await expect(panel.getByText("Couldn't load the chart")).toBeVisible();

    const tryAgain = panel.getByRole('button', {name: 'Try again'});
    const unreachable = page.waitForEvent('requestfailed', isPageAsked);
    await tryAgain.click();
    await unreachable;
    await expect(tryAgain).toBeEnabled();
    await expect(panel.getByText("Couldn't load the chart")).toBeVisible();
    expect(reports).toEqual([]);
    await page.unroute(isPageUrl);

    const release = await holdRequests(page, isPageUrl);
    const asked = page.waitForRequest(isPageAsked);
    const answered = page.waitForEvent('requestfinished', isPageAsked);
    try {
      await tryAgain.click();
      await asked;
      await closeButton(page).click();
      await expect(panel).toBeHidden();
    } finally {
      release();
    }
    await answered;
    await row(page, 'Example Phone').getByRole('button').click();
    await expect(panel.getByText("Couldn't load the chart")).toBeVisible();
    await expect.poll(() => reports.length).toBe(1);
    expect(documents).toEqual(['/upcoming']);

    await tryAgain.click();
    await expect.poll(() => documents).toEqual(['/upcoming', '/upcoming']);
    await expect(panel.getByText("Couldn't load the chart")).toBeVisible();
    await page.unroute(PANEL);
    await panel.getByRole('button', {name: 'Try again'}).click();
    await expect(paymentChart(page)).toBeVisible();
  });
}
