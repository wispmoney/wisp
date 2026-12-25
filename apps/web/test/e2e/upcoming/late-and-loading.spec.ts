import type {Page} from '@playwright/test';
import type {RecurringSeries} from '@wisp/contracts';

import {mockRecurringPage, recurringLists, recurringSeries} from '../../data/recurring.data';
import {expect, test} from '../../fixtures';
import {errorReply, holdRequests} from '../../utils/api-mocks';
import {atLargeText, atUsualText, boxOf} from '../../utils/layout';
import {calendar, calendarDay, figureOf, row, section} from '../../utils/upcoming';

test.use({
  timezoneId: 'Europe/Amsterdam',
  serviceWorkers: 'block',
  storageState: {cookies: [], origins: []},
});

const TODAY = '2026-10-15';
const LISTS = '**/recurring-series?**';
const EXPECTED = '**/recurring-series/expected?**';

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

test.beforeEach(({page}) => page.clock.setFixedTime(new Date(`${TODAY}T10:00:00Z`)));

for (const {bills, total} of [
  {bills: [ENERGY, PHONE], total: '€30.00'},
  {bills: [ENERGY, WATER, PHONE], total: '€75.50'},
])
  test(`with ${bills.length - 1} late, a chosen late day leaves Late whole and first, and the late count leads to it`, async ({
    page,
  }) => {
    await page.setViewportSize({width: 390, height: 844});
    await mockRecurringPage(page, recurringLists(bills));
    await page.goto('/upcoming');
    const late = section(page, 'Late');
    await calendarDay(page, '2026-09-24').click();
    const chosen = section(page, 'Thursday 24 September');
    await expect(row(chosen, 'Example Energy')).toBeVisible();
    await expect(chosen).toContainText('1 payment · €30.00');
    await expect(late.getByRole('listitem')).toHaveCount(bills.length - 1);
    await expect(late).toContainText(total);
    expect((await boxOf(late)).y).toBeLessThan((await boxOf(chosen)).y);
    await page.getByRole('button', {name: `${bills.length - 1} late`, exact: true}).click();
    await expect(late).toBeFocused();
    await expect(late).toBeInViewport();
  });

const recordReadable = (page: Page) =>
  page.addInitScript(() => {
    const seen = new Map<string, string[]>();
    Object.assign(window, {readable: seen});
    const look = () => {
      const counts = new Map<string, number>();
      const texts = document.createTreeWalker(document, NodeFilter.SHOW_TEXT);
      for (let text = texts.nextNode(); text; text = texts.nextNode()) {
        const parent = text.parentElement;
        const words = text.textContent?.trim();
        if (!words || !parent?.closest('main') || parent.closest('.sr-only, h1')) continue;
        if (!parent.checkVisibility({visibilityProperty: true})) continue;
        const range = document.createRange();
        range.selectNodeContents(text);
        const {x, y} = range.getBoundingClientRect();
        const day = parent.closest<HTMLElement>('[data-day]')?.dataset.day ?? '';
        const nth = (counts.get(day + words) ?? 0) + 1;
        counts.set(day + words, nth);
        const name = `${day} ${words} ${nth}`;
        const places = seen.get(name) ?? [];
        const place = `${Math.round(x)},${Math.round(y)}`;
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

for (const width of [1440, 390])
  test(`with a bill 3 weeks late, no words move while Upcoming loads at ${width}px, on a first visit and the next`, async ({
    page,
  }) => {
    await page.setViewportSize({width, height: 900});
    await mockRecurringPage(page, recurringLists([ENERGY, PHONE]));
    await recordReadable(page);
    for (const visit of ['first', 'next']) {
      const release = await holdRequests(page, EXPECTED, {times: 1});
      const today = calendar(page).locator(`[data-day="${TODAY}"] :text-is("15")`);
      try {
        await page.goto('/upcoming');
        await expect(page.getByRole('status', {name: 'Loading recurring payments'})).toBeVisible();
        await page.evaluate(() => document.fonts.ready);
        await expect(today).toBeVisible({visible: visit === 'next'});
      } finally {
        release();
      }
      await expect(section(page, 'Late')).toBeVisible();
      await expect(today).toBeVisible();
      expect(await movedTexts(page), visit).toEqual([]);
    }
  });

test('on a first visit without an answer, the days stand after 2 seconds', async ({page}) => {
  await mockRecurringPage(page, recurringLists([PHONE]));
  const release = await holdRequests(page, LISTS);
  const today = calendar(page).locator(`[data-day="${TODAY}"] :text-is("15")`);
  try {
    await page.goto('/upcoming');
    await expect(today).toBeAttached();
    await expect(today).toBeHidden();
    await expect(today).toBeVisible();
    await expect(page.getByRole('status', {name: 'Loading recurring payments'})).toBeVisible();
  } finally {
    release();
  }
  await expect(section(page, 'Tuesday 20 October')).toBeVisible();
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
    await expect(figureOf(page)).toContainText('€49.00 left to pay in October');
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
  await expect(figureOf(page)).toContainText('€30.00 left to pay in October · €19.00 paid');
});

test('a group whose payments are not converted yet names no total', async ({page}) => {
  const abroad = bill(6, 'Example Hosting', '2026-10-12', {amount: null, currency: 'USD'});
  await mockRecurringPage(page, recurringLists([abroad, PHONE]));
  await page.goto('/upcoming');
  const late = section(page, 'Late');
  await expect(row(late, 'Example Hosting')).toBeVisible();
  await expect(late.locator('[data-group-heading]')).toHaveText('Late');
  await calendarDay(page, '2026-10-12').click();
  await expect(section(page, 'Monday 12 October').getByRole('paragraph')).toHaveText('1 payment');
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
            const texts = document.createTreeWalker(day, NodeFilter.SHOW_TEXT);
            const found: string[] = [];
            for (let text = texts.nextNode(); text; text = texts.nextNode()) {
              if (!text.textContent?.trim() || text.parentElement!.closest('.sr-only')) continue;
              const words = document.createRange();
              words.selectNodeContents(text);
              const box = words.getBoundingClientRect();
              if (box.left < left - 1 || box.right > right + 1)
                found.push(`${day.dataset.day} ${text.textContent}`);
            }
            return found;
          }),
        );
    await page.clock.setFixedTime(new Date('2026-11-01T10:00:00Z'));
    for (const at of [atUsualText, atLargeText])
      for (const width of [1000, 1024, 1200, 1440, 390]) {
        await page.setViewportSize({width, height: 900});
        await page.goto('/upcoming');
        await at(page, async () => {
          await expect(calendarDay(page, '2026-11-12')).toBeEnabled();
          await expect.poll(cut, `${width}px`).toEqual([]);
          await expect(calendarDay(page, '2026-11-01')).toContainText('Today');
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
  test(`at ${width}px${at === atLargeText ? ' and large text' : ''}, late rows say how late they are and the month line keeps both amounts whole`, async ({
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
      const outside = (words: RegExp, scope: string) =>
        page.locator(scope).evaluateAll(
          (all, [source]) =>
            all.flatMap((one) => {
              const texts = document.createTreeWalker(one, NodeFilter.SHOW_TEXT);
              const found: string[] = [];
              for (let text = texts.nextNode(); text; text = texts.nextNode()) {
                const parent = text.parentElement!;
                if (!new RegExp(source).test(text.textContent!) || !parent.checkVisibility())
                  continue;
                if (parent.closest('.sr-only')) continue;
                const range = document.createRange();
                range.selectNodeContents(text);
                const words = range.getBoundingClientRect();
                for (
                  let box: Element | null = parent;
                  box && box !== one;
                  box = box.parentElement
                ) {
                  if (getComputedStyle(box).overflowX === 'visible') continue;
                  const edge = box.getBoundingClientRect();
                  const isInside =
                    words.right <= edge.right + 1 &&
                    words.left >= edge.left - 1 &&
                    words.top >= edge.top - 3 &&
                    words.bottom <= edge.bottom + 3;
                  if (!isInside) found.push(text.textContent!);
                }
              }
              return found;
            }),
          [words.source],
        );
      expect(await outside(/days late$/, '#upcoming-late li')).toEqual([]);
      expect(
        await outside(/left to pay|paid$/, 'section[aria-label^="Bills in"] > div:last-child'),
      ).toEqual([]);
    });
  });

test('the line beside the calendar runs down the whole calendar, whatever the list holds', async ({
  page,
}) => {
  await page.setViewportSize({width: 1280, height: 900});
  await mockRecurringPage(page, recurringLists([ENERGY, PHONE]));
  await page.goto('/upcoming');
  const side = page.getByRole('complementary', {name: 'Coming up'});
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
