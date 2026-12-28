import type {Locator, Page} from '@playwright/test';
import type {BankTransactionsResponse} from '@wisp/contracts';

import {HOME_NOW, cashFlowBankData, paid} from '../../data/home-bank-data.data';
import {withRows} from '../../data/spending-bank-data.data';
import {expect, test, transactionList} from '../../fixtures';
import {expectAccessible, recordAnnouncements} from '../../utils/accessibility';
import {holdRequests, rateLimited} from '../../utils/api-mocks';
import {nextFrames} from '../../utils/bank-refresh';
import {skipClock} from '../../utils/clock';
import {
  animationsSettled,
  atLargeText,
  boxOf,
  brokenAmounts,
  expectLoaded,
  expectNoHorizontalOverflow,
  expectTheme,
  pageScroller,
  storeTheme,
} from '../../utils/layout';
import {underlineOf} from '../../utils/pixels';
import {recordQueries} from '../../utils/requests';
import {flushPersistence, offlineStatus, refocus} from '../../utils/saved-data';

// Playwright: page.route misses requests a service worker answers.
test.use({timezoneId: 'Europe/Amsterdam', serviceWorkers: 'block'});

const LIST = /\/bank-transactions\?/;
const MERCHANTS = /\/merchants\?/;
const PANEL_CODE = '**/assets/quick-search-*.js';

const BOOKS = Array.from({length: 7}, (_, index) =>
  paid(`2026-10-${10 + index}`, `-${20 + index}.50`, 'Example Bookshop', 'SHOPPING'),
);
const withBooks = () => withRows(cashFlowBankData(), ...BOOKS);

const UNBROKEN = 'Donaudampfschifffahrtsgesellschaftskapitaensversicherung';
const withWorstNames = () =>
  withRows(
    cashFlowBankData(),
    ...Array.from({length: 6}, (_, index) =>
      paid('2026-11-05', `-${1_234_567 + index}.89`, `${UNBROKEN} ${index}`, 'SHOPPING'),
    ),
  );

const searches =
  (text: string) =>
  (request: {url: () => string}): boolean => {
    const {searchParams} = new URL(request.url());
    return [searchParams.get('filter[search]'), searchParams.get('search')].includes(text);
  };

function quickSearch(page: Page) {
  const layer = page.getByRole('dialog', {name: 'Search', exact: true});
  const group = (name: string) => layer.getByRole('group', {name});
  return {
    layer,
    field: layer.getByRole('searchbox', {name: 'Search'}),
    button: page.getByRole('button', {name: 'Search', exact: true}).filter({visible: true}),
    pages: group('Pages'),
    merchants: group('Merchants'),
    recent: group('Recent transactions'),
    transactions: group('Transactions'),
    results: layer.getByRole('link', {
      name: /^See (all [\d,]+ transactions|results in Transactions)$/,
    }),
    status: layer.getByRole('status').first(),
  };
}

async function openWithSlash(page: Page) {
  const search = quickSearch(page);
  await expect(page.getByRole('heading', {level: 1})).toBeVisible();
  await expect(search.layer).toHaveCount(0);
  await page.keyboard.press('/');
  await expect(search.field).toBeFocused();
  return search;
}

const recordShown = (layer: Locator) =>
  layer.evaluateHandle((element) => {
    const shown = () =>
      JSON.stringify({
        groups: [...element.querySelectorAll('h3')].map((heading) => heading.textContent),
        rows: [...element.querySelectorAll('li a')].map((row) => row.textContent),
        grey: element.querySelectorAll('[data-bone-row]').length,
        message: element.querySelector('p:not([role])')?.textContent,
      });
    const all = [shown()];
    new MutationObserver(() => {
      if (all[all.length - 1] !== shown()) all.push(shown());
    }).observe(element, {childList: true, subtree: true, characterData: true});
    return all;
  });

const rowsTooWideOrOver = (group: Locator) =>
  group.evaluate((element) => {
    const {left, right} = element.getBoundingClientRect();
    const rows = [...element.querySelectorAll('li a')];
    return rows.flatMap((row, index) => {
      const box = row.getBoundingClientRect();
      const above = rows[index - 1]?.getBoundingClientRect();
      const isWide = box.left < left - 0.5 || box.right > right + 0.5;
      const isOver = above && above.bottom > box.top + 0.5;
      return isWide || isOver ? [row.textContent] : [];
    });
  });

const hintFits = (field: Locator) =>
  field.evaluate((input: HTMLInputElement) => {
    input.value = input.placeholder;
    const fits = input.scrollWidth <= input.clientWidth;
    input.value = '';
    return fits;
  });

const stopTimers = async (page: Page) =>
  page.clock.pauseAt(await page.evaluate(() => Date.now() + 1000));

test.describe('quick search', () => {
  test.beforeEach(async ({page, bankData}) => {
    await page.clock.setFixedTime(HOME_NOW);
    await bankData(withBooks());
  });

  test('opens with / on the latest transactions, and Back from the one opened returns to the same place', async ({
    page,
  }) => {
    await page.goto('/upcoming');
    await expectLoaded(page);
    const scroller = pageScroller(page);
    await scroller.evaluate((element) => element.scrollTo(0, 200));
    const placed = await scroller.evaluate(({scrollTop}) => scrollTop);
    const {layer, field, recent} = await openWithSlash(page);
    await expect(recent.getByRole('link')).toHaveCount(5);
    await expect(layer.getByRole('link', {name: 'View all transactions'})).toBeVisible();

    await page.keyboard.type('bookshop');
    const {results, transactions} = quickSearch(page);
    await expect(transactions.getByRole('link')).toHaveCount(5);
    await expect(results).toHaveText('See all 7 transactions');
    expect(Math.min(...(await underlineOf(results)))).toBeGreaterThan(0.95);
    await field.fill('20.50');
    await expect(results).toHaveText('See results in Transactions');
    await field.fill('bookshop');
    await expect(results).toHaveText('See all 7 transactions');
    await expect(page).toHaveURL(/\/upcoming$/);

    await transactions.getByRole('link').first().click();
    await expect(page).toHaveURL(/\/transactions\?transactionId=/);
    await expect(layer).toHaveCount(0);
    await expect(page.getByRole('complementary', {name: 'Transaction', exact: true})).toBeVisible();
    await page.goBack();
    await expect(page).toHaveURL(/\/upcoming$/);
    await expect(layer).toHaveCount(0);
    await expect.poll(() => scroller.evaluate(({scrollTop}) => scrollTop)).toBe(placed);

    await page.keyboard.press('/');
    await expect(field).toHaveValue('');
    await field.fill('housing');
    await page.keyboard.press('Escape');
    await page.keyboard.press('/');
    await expect(field).toHaveValue('');
    await expect(field).toBeFocused();
  });

  test('finds a merchant and a page, each opened with the arrow keys and Enter', async ({page}) => {
    await page.goto('/accounts');
    await expectLoaded(page);
    const {field, merchants, pages, status} = await openWithSlash(page);
    await page.keyboard.type('bookshop');
    await expect(merchants.getByRole('link')).toHaveText(/Example Bookshop/);
    await page.keyboard.press('ArrowDown');
    await expect(merchants.getByRole('link')).toBeFocused();
    await page.keyboard.press('ArrowUp');
    await expect(field).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(/\/trends\?merchant=/);
    await expect(page.getByRole('complementary', {name: 'Merchant'})).toBeVisible();

    await openWithSlash(page);
    await page.keyboard.type('secur');
    await expect(pages.getByRole('link')).toHaveText(/Security/);
    await page.keyboard.press('ArrowDown');
    await page.keyboard.type('i');
    await expect(field).toHaveValue('securi');
    await expect(field).toBeFocused();
    await expect(status).toHaveText('1 page');
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(/\/settings\/security/);
    await page.goBack();
    await expect(page).toHaveURL(/\/trends\?merchant=/);
  });

  test('Enter in the field opens all it counted in Transactions, and says the counts aloud', async ({
    page,
  }) => {
    await page.goto('/');
    await expectLoaded(page);
    const {field, results, status} = quickSearch(page);
    await quickSearch(page).button.click();
    await expect(field).toBeFocused();
    const heard = await recordAnnouncements(status);
    await field.fill('bookshop');
    await expect(results).toBeVisible();
    await expect.poll(heard).toContain('1 merchant, 7 transactions');
    await field.press('Enter');
    await expect(page).toHaveURL(/\/transactions\?search=bookshop$/);
    await expect(transactionList(page).search).toHaveValue('bookshop');
    await expect(page.getByRole('main')).toContainText('7 transactions');
  });

  test('Enter opens the first result once no transaction matches, and Transactions while that is unknown or failed', async ({
    page,
  }) => {
    await page.goto('/');
    await expectLoaded(page);
    const {field, status, transactions} = await openWithSlash(page);
    await field.fill('trends');
    await expect(status).toHaveText('1 page');
    await field.press('Enter');
    await expect(page).toHaveURL(/\/trends$/);

    const release = await holdRequests(page, LIST, {when: searches('upcoming')});
    try {
      await openWithSlash(page);
      await field.fill('upcoming');
      await expect.poll(() => release.held.length).toBe(1);
      await field.press('Enter');
      await expect(page).toHaveURL(/\/transactions\?search=upcoming$/);
    } finally {
      release();
    }

    await rateLimited(page, LIST, {when: searches('accounts')});
    await page.goto('/');
    await expectLoaded(page);
    await openWithSlash(page);
    await field.fill('accounts');
    await expect(transactions).toContainText("Couldn't load transactions.");
    await field.press('Enter');
    await expect(page).toHaveURL(/\/transactions\?search=accounts$/);
  });

  test('/ stays a character in a field, and does nothing over an open sheet or in Add data', async ({
    page,
  }) => {
    await page.goto('/transactions');
    await expectLoaded(page);
    const {layer} = quickSearch(page);
    const {search} = transactionList(page);
    await search.press('/');
    await expect(search).toHaveValue('/');
    await search.fill('');
    await page.getByRole('button', {name: 'Filters', exact: true}).click();
    const filters = page.getByRole('dialog', {name: 'Filters'});
    await expect(filters).toBeVisible();
    await page.keyboard.press('/');
    await page.keyboard.press('Escape');
    await expect(filters).toHaveCount(0);
    await expect(layer).toHaveCount(0);

    await page
      .getByRole('main')
      .getByRole('button', {name: /^Example Bookshop/})
      .first()
      .click();
    await page
      .getByRole('complementary', {name: 'Transaction', exact: true})
      .getByRole('button', {name: /^Note/})
      .click();
    const note = page.getByRole('textbox', {name: /^Note for /});
    await note.press('/');
    await expect(note).toHaveValue('/');
    await expect(layer).toHaveCount(0);

    await page.goto('/add-data');
    await expect(page.getByRole('heading', {level: 1})).toBeVisible();
    await page.keyboard.press('/');
    await page.goto('/settings/appearance');
    await expect(page.getByRole('heading', {name: 'Appearance'})).toBeVisible();
    await openWithSlash(page);
  });

  test('a group that failed says so with Try again, and the others can be used', async ({page}) => {
    await page.goto('/');
    await expectLoaded(page);
    let failing = true;
    await rateLimited(page, LIST, {when: (request) => failing && searches('bookshop')(request)});
    const {merchants, transactions} = await openWithSlash(page);
    await page.keyboard.type('bookshop');
    await expect(merchants.getByRole('link')).toBeVisible();
    await expect(transactions).toContainText("Couldn't load transactions.");
    failing = false;
    await transactions.getByRole('button', {name: 'Try again'}).click();
    await expect(transactions.getByRole('link')).toHaveCount(5);
  });

  test('when transactions and merchants both fail, one message asks for both again', async ({
    page,
  }) => {
    await page.goto('/');
    await expectLoaded(page);
    let failing = true;
    for (const url of [LIST, MERCHANTS])
      await rateLimited(page, url, {when: (request) => failing && searches('bookshop')(request)});
    const {field, layer, merchants, transactions} = await openWithSlash(page);
    await field.fill('bookshop');
    await expect(layer.getByRole('alert')).toHaveText(
      /^Couldn't load transactions and merchants\./,
    );
    failing = false;
    await layer.getByRole('button', {name: 'Try again'}).click();
    await expect(transactions.getByRole('link')).toHaveCount(5);
    await expect(merchants.getByRole('link')).toHaveText(/Example Bookshop/);
  });

  test('with merchants failed, the transactions are still counted aloud, and Enter opens Transactions when none matches', async ({
    page,
  }) => {
    await page.goto('/');
    await expectLoaded(page);
    await rateLimited(page, MERCHANTS);
    const {field, merchants, status} = await openWithSlash(page);
    await field.fill('bookshop');
    await expect(merchants).toContainText("Couldn't load merchants.");
    await expect(status).toHaveText('7 transactions');
    await field.fill('nothing like this');
    await expect(status).toHaveText('No transactions match');
    await field.press('Enter');
    await expect(page).toHaveURL(/\/transactions\?search=nothing/);
  });

  test('merchants that answer late come below the transactions, which keep their place', async ({
    page,
  }) => {
    await page.goto('/');
    await expectLoaded(page);
    const release = await holdRequests(page, MERCHANTS, {when: searches('bookshop')});
    try {
      const {field, layer, merchants, results, transactions} = await openWithSlash(page);
      await field.fill('bookshop');
      await expect(transactions.getByRole('link')).toHaveCount(5);
      await animationsSettled(layer);
      const places = () =>
        Promise.all([transactions.getByRole('link').first(), results].map(boxOf));
      const before = await places();
      release();
      await expect(merchants.getByRole('link')).toHaveText(/Example Bookshop/);
      expect(await places()).toEqual(before);
      expect((await boxOf(merchants)).y).toBeGreaterThan(before[1].y);
    } finally {
      release();
    }
  });

  test('a late answer to earlier text never shows under the newer text', async ({page}) => {
    await page.goto('/');
    await expectLoaded(page);
    const late = page.waitForResponse((response) => searches('housing')(response.request()));
    const release = await holdRequests(page, LIST, {when: searches('housing')});
    const asked = recordQueries(page, /\/bank-transactions$/, (query) =>
      query.has('filter[search]'),
    );
    const {field, results, transactions} = await openWithSlash(page);
    try {
      await field.fill('housing');
      await expect.poll(() => release.held.length).toBe(1);
      await field.fill('bookshop');
      await expect(results).toHaveText('See all 7 transactions');
    } finally {
      release();
    }
    await (await late).finished();
    await expect(results).toHaveText('See all 7 transactions');
    await expect(transactions.getByRole('link', {name: /^Example Bookshop/})).toHaveCount(5);
    expect(asked.all.map((query) => query.get('filter[search]'))).toEqual(['housing', 'bookshop']);
  });

  test('text without a match says so in a panel of the same height, and Clear search returns to the latest transactions', async ({
    page,
  }) => {
    await page.setViewportSize({width: 1440, height: 1000});
    await page.goto('/');
    await expectLoaded(page);
    const {field, layer, recent} = await openWithSlash(page);
    await animationsSettled(layer);
    const {y, height} = await boxOf(layer);
    expect(y).toBe(64);
    await field.fill('nothing like this');
    await expect(layer).toContainText('No matches for "nothing like this".');
    expect(await boxOf(layer)).toMatchObject({y, height});
    await expect(layer.getByRole('link')).toHaveCount(0);

    await layer.getByRole('button', {name: 'Clear search'}).click();
    await expect(field).toBeFocused();
    await expect(field).toHaveValue('');
    await expect(recent.getByRole('link')).toHaveCount(5);
  });

  test('offline, pages and the latest transactions can be opened, and a search says why it waits', async ({
    page,
    context,
  }) => {
    await page.goto('/');
    await expectLoaded(page);
    const {field, layer, pages, recent, transactions} = await openWithSlash(page);
    await expect(recent.getByRole('link')).toHaveCount(5);
    await context.setOffline(true);
    await field.fill('trends');
    await expect(transactions).toContainText("You're offline");
    await expect(layer.getByRole('group', {name: 'Merchants'})).toHaveCount(0);
    await field.fill('');
    await expect(recent.getByRole('link')).toHaveCount(5);
    await field.fill('trends');
    await expect(pages.getByRole('link')).toHaveText(/Trends/);
  });

  for (const {width, theme} of [
    {width: 1000, theme: 'light'},
    {width: 1440, theme: 'dark'},
  ] as const)
    test(`fits at ${width} px in the ${theme} theme, also at large text`, async ({page}) => {
      await page.setViewportSize({width, height: 800});
      await storeTheme(page, theme);
      await page.goto('/');
      await expectTheme(page, theme);
      await expectLoaded(page);
      const check = async () => {
        const {field, layer, transactions} = await openWithSlash(page);
        await expect(field).toHaveAttribute(
          'placeholder',
          'Search pages, merchants and transactions',
        );
        expect(await hintFits(field)).toBe(true);
        await field.fill('bookshop');
        await expect(transactions.getByRole('link')).toHaveCount(5);
        await animationsSettled(layer);
        const {x, width: wide} = await boxOf(layer);
        expect(x).toBeGreaterThanOrEqual(0);
        expect(x + wide).toBeLessThanOrEqual(width);
        await expectNoHorizontalOverflow(page);
        await expectAccessible(page);
        await field.press('Escape');
        await expect(layer).toHaveCount(0);
      };
      await check();
      await atLargeText(page, check);
    });
});

test('Escape closes quick search, returns focus and keeps the text nowhere', async ({
  page,
  bankData,
}) => {
  await page.clock.install({time: HOME_NOW});
  await bankData(withBooks());
  await page.goto('/');
  await expectLoaded(page);
  const {button, field, layer, transactions} = quickSearch(page);
  await button.click();
  await field.fill('bookshop');
  await expect(transactions.getByRole('link').first()).toBeVisible();
  await field.press('Escape');
  await expect(layer).toHaveCount(0);
  await expect(button).toBeFocused();
  expect(page.url()).not.toContain('bookshop');
  await flushPersistence(page);
  const stored = await page.evaluate(() =>
    JSON.stringify([{...localStorage}, {...sessionStorage}]),
  );
  expect(stored).toContain('quick-search');
  expect(stored).not.toContain('bookshop');
});

test.describe('while an answer is on its way', () => {
  test.beforeEach(async ({page, bankData}) => {
    await page.clock.install({time: HOME_NOW});
    await bankData(withBooks());
    await page.goto('/');
    await expectLoaded(page);
  });

  for (const {name, from, to, shows} of [
    {name: 'fewer pages', from: 't', to: 'tr', shows: /Trends/},
    {name: 'the same rows', from: 'booksho', to: 'bookshop', shows: /Example Bookshop/},
    {name: 'no match again', from: 'zzqq', to: 'zzqqw', shows: /No matches for "zzqqw"/},
  ])
    test(`one more letter changes everything found once, to ${name}`, async ({page}) => {
      const {field, layer, status} = await openWithSlash(page);
      await field.fill(from);
      await expect(status).not.toBeEmpty();
      await stopTimers(page);
      const shown = await recordShown(layer);
      const answers = [LIST, MERCHANTS].map((url) =>
        page.waitForResponse((answer) => url.test(answer.url()) && searches(to)(answer.request())),
      );
      await field.fill(to);
      await page.clock.runFor(300);
      await Promise.all((await Promise.all(answers)).map((answer) => answer.finished()));
      await expect
        .poll(async () => {
          await page.clock.runFor(10);
          return status.textContent();
        })
        .not.toBe('');
      await expect(layer).toContainText(shows);
      const changes = new Set(await shown.jsonValue());
      expect([...changes].slice(1, -1), 'shown between the two answers').toEqual([]);
    });

  test('a result of the text before cannot be chosen by key, and Enter searches for the new text', async ({
    page,
  }) => {
    const {field, transactions} = await openWithSlash(page);
    await field.fill('bookshop');
    await expect(transactions.getByRole('link')).toHaveCount(5);
    await stopTimers(page);
    await field.fill('example');
    await field.press('ArrowDown');
    await expect(field).toBeFocused();
    await expect(transactions.getByRole('link')).toHaveCount(5);
    await transactions.getByRole('link').first().press('Enter');
    await expect(page).toHaveURL(/\/$/);
    await field.press('Enter');
    await expect(page).toHaveURL(/\/transactions\?search=example$/);
  });

  test('a press on a result of the text before opens that result', async ({page}) => {
    const {field, transactions} = await openWithSlash(page);
    await field.fill('bookshop');
    await expect(transactions.getByRole('link')).toHaveCount(5);
    await stopTimers(page);
    await field.fill('example');
    await transactions.getByRole('link').first().click();
    await expect(page).toHaveURL(/transactionId=/);
  });

  test('after no match, grey rows and then the merchant found show while the transactions are still on their way', async ({
    page,
  }) => {
    const {field, layer, merchants, transactions} = await openWithSlash(page);
    await field.fill('zzqq');
    await expect(layer).toContainText('No matches for "zzqq"');
    const [list, shops] = await Promise.all(
      [LIST, MERCHANTS].map((url) => holdRequests(page, url, {when: searches('bookshop')})),
    );
    try {
      await field.fill('bookshop');
      await expect(transactions).toBeVisible();
      await expect(layer).not.toContainText('No matches');
      shops();
      await expect(merchants.getByRole('link')).toHaveText(/Example Bookshop/);
      await expect(transactions.getByRole('link')).toHaveCount(0);
    } finally {
      list();
      shops();
    }
    await expect(transactions.getByRole('link')).toHaveCount(5);
  });

  for (const {slow, url} of [
    {slow: 'Merchants', url: MERCHANTS},
    {slow: 'Transactions', url: LIST},
  ])
    test(`after no match, ${slow} on their way show grey rows when the other group finds nothing`, async ({
      page,
    }) => {
      const {field, layer} = await openWithSlash(page);
      await field.fill('zzqq');
      await expect(layer).toContainText('No matches for "zzqq"');
      const release = await holdRequests(page, url, {when: searches('plumber')});
      const greyRows = layer.getByRole('group', {name: slow}).locator('[data-bone-row]');
      try {
        await field.fill('plumber');
        await expect(layer).not.toContainText('No matches');
        await expect(greyRows.first()).toBeVisible();
        await expect(layer.locator('h3')).toHaveText([slow]);
      } finally {
        release();
      }
      await expect(layer).toContainText('No matches for "plumber"');
    });

  test('Enter opens the page shown once no transaction matches, while merchants are still on their way', async ({
    page,
  }) => {
    const {field, pages} = await openWithSlash(page);
    await stopTimers(page);
    const shops = await holdRequests(page, MERCHANTS, {when: searches('upcoming')});
    const list = page.waitForResponse(
      (answer) => LIST.test(answer.url()) && searches('upcoming')(answer.request()),
    );
    try {
      await field.fill('upcoming');
      await page.clock.runFor(300);
      await (await list).finished();
      await page.clock.runFor(250);
      await expect(pages.getByRole('link')).toHaveText(/Upcoming/);
      await field.press('Enter');
      await expect(page).toHaveURL(/\/upcoming$/);
    } finally {
      shops();
    }
  });

  test('closing stops the requests that are still running', async ({page}) => {
    const {field} = await openWithSlash(page);
    const holds = await Promise.all(
      [LIST, MERCHANTS].map((url) => holdRequests(page, url, {when: searches('bookshop')})),
    );
    const running = () => holds.flatMap(({held}) => held).filter((request) => !request.failure());
    try {
      await field.fill('bookshop');
      await expect.poll(() => running().length).toBe(2);
      await field.press('Escape');
      await expect.poll(() => running().length).toBe(0);
    } finally {
      for (const release of holds) release();
    }
  });

  test('closing right after typing asks for nothing more', async ({page}) => {
    const asked = recordQueries(page, /\/(bank-transactions|merchants)$/, (query) =>
      [...query.values()].includes('bookshop'),
    );
    const {field, layer} = await openWithSlash(page);
    await field.fill('bookshop');
    await field.press('Escape');
    await page.clock.runFor(2000);
    await expect(layer).toHaveCount(0);
    await refocus(page);
    await openWithSlash(page);
    expect(asked.all).toEqual([]);
  });

  test('after closing, the state line keeps the time of the page', async ({page, context}) => {
    const {layer, recent} = await openWithSlash(page);
    await expect(recent.getByRole('link')).toHaveCount(5);
    await page.keyboard.press('Escape');
    await expect(layer).toHaveCount(0);
    await skipClock(page, '20:00');
    await refocus(page);
    await expectLoaded(page);
    await context.setOffline(true);
    await expect(offlineStatus(page)).toContainText('updated 13:20');
  });
});

for (const {computer, userAgent, chord, named} of [
  {computer: 'a Mac', userAgent: 'Macintosh', chord: 'Meta+k', named: '/ Meta+K'},
  {computer: 'other computers', userAgent: 'Windows', chord: 'Control+k', named: '/ Control+K'},
])
  test.describe(`on ${computer}`, () => {
    test.use({userAgent});

    test(`${chord} opens quick search, also from a text field, closes it again, and does nothing over an open sheet`, async ({
      page,
      bankData,
    }) => {
      await bankData(withBooks());
      await page.goto('/transactions');
      await expectLoaded(page);
      const {button, field, layer} = quickSearch(page);
      await expect(button).toHaveAttribute('aria-keyshortcuts', named);
      const heldBack = await page.evaluateHandle(() => {
        const presses: boolean[] = [];
        window.addEventListener('keydown', (event) => {
          if (event.key === 'k') presses.push(event.defaultPrevented);
        });
        return presses;
      });
      const {search} = transactionList(page);
      await search.fill('book');
      await page.keyboard.press(chord);
      await expect(field).toBeFocused();
      await expect(field).toHaveValue('');
      await expect(page).toHaveURL(/search=book/);
      await nextFrames(page);
      await expect(field).toBeFocused();
      await page.keyboard.press(chord);
      await expect(layer).toHaveCount(0);
      await expect(search).toBeFocused();
      await expect(search).toHaveValue('book');

      await page.getByRole('button', {name: /^Filters/}).click();
      const filters = page.getByRole('dialog', {name: 'Filters'});
      await expect(filters).toBeVisible();
      await page.keyboard.press(chord);
      await nextFrames(page);
      await expect(layer).toHaveCount(0);
      await page.keyboard.press('Escape');
      await expect(filters).toHaveCount(0);

      await page.setViewportSize({width: 999, height: 800});
      await expect(button).toHaveCount(0);
      await page.keyboard.press(chord);
      await nextFrames(page);
      await expect(layer).toHaveCount(0);
      expect(await heldBack.jsonValue()).toEqual([true, true, false, false]);
    });
  });

for (const [way, leave] of [
  ['a press on another field', () => Promise.resolve()],
  ['Escape', (page: Page) => page.keyboard.press('Escape')],
  [
    'the shortcut, Ctrl+K or on a Mac Cmd+K,',
    async (page: Page) => {
      await page.keyboard.press('Control+k');
      await page.keyboard.press('Meta+k');
    },
  ],
] as const)
  test(`${way} before quick search has loaded cancels it`, async ({page, bankData}) => {
    await bankData(withBooks());
    await page.goto('/transactions');
    await expectLoaded(page);
    const release = await holdRequests(page, PANEL_CODE);
    const {layer, field} = quickSearch(page);
    const {search} = transactionList(page);
    try {
      await page.getByRole('heading', {level: 1}).click();
      await page.keyboard.press('/');
      await expect.poll(() => release.held.length).toBe(1);
      await leave(page);
      await search.click();
      await page.keyboard.type('market');
      await expect(search).toHaveValue('market');
      const loaded = page.waitForResponse(PANEL_CODE);
      release();
      await (await loaded).finished();
    } finally {
      release();
    }
    await search.blur();
    await page.keyboard.press('/');
    await expect(field).toHaveValue('');
    await expect(layer).toHaveCount(1);
  });

for (const width of [1000, 1440])
  test(`worst-case names and amounts stay whole and apart at ${width} px, also at large text`, async ({
    page,
    bankData,
  }) => {
    await page.setViewportSize({width, height: 900});
    await page.clock.setFixedTime(HOME_NOW);
    await bankData(withWorstNames());
    await page.goto('/accounts');
    await expectLoaded(page);
    const check = async () => {
      const {field, layer, merchants, recent, transactions} = await openWithSlash(page);
      const rowsFit = async (group: Locator) => {
        await expect(group.getByRole('link').first()).toBeVisible();
        await animationsSettled(layer);
        expect(await brokenAmounts(layer)).toEqual([]);
        expect(await rowsTooWideOrOver(group)).toEqual([]);
      };
      await expect(recent).toContainText(UNBROKEN);
      await rowsFit(recent);
      await field.fill(UNBROKEN);
      await expect(merchants).toContainText(UNBROKEN);
      await rowsFit(merchants);
      await rowsFit(transactions);
      await expectNoHorizontalOverflow(page);
      await field.press('Escape');
    };
    await check();
    await atLargeText(page, check);
  });

test('below 1000 px there is no quick search, and a window made narrower closes it with focus on the page', async ({
  page,
  bankData,
}) => {
  await page.setViewportSize({width: 1000, height: 800});
  await page.clock.setFixedTime(HOME_NOW);
  await bankData(withBooks());
  await page.goto('/');
  await expectLoaded(page);
  const {button, field, layer} = quickSearch(page);
  await button.click();
  await field.fill('bookshop');
  await page.setViewportSize({width: 999, height: 800});
  await expect(layer).toHaveCount(0);
  await expect(page.getByRole('heading', {level: 1})).toBeFocused();
  await expect(button).toHaveCount(0);
  await page.keyboard.press('/');
  await nextFrames(page);
  await expect(layer).toHaveCount(0);

  await page.setViewportSize({width: 1000, height: 800});
  await openWithSlash(page);
});

test('without any transaction, quick search leads to Add data', async ({
  page,
  freshAccount: _account,
}) => {
  const answered = page.waitForResponse((response) => LIST.test(response.url()));
  await page.goto('/accounts');
  await expect(page.getByRole('heading', {level: 1})).toBeVisible();
  const {layer} = await openWithSlash(page);
  expect(((await (await answered).json()) as BankTransactionsResponse).total).toBe(0);
  await expect(layer).toContainText('No transactions yet.');
  await layer.getByRole('link', {name: 'Add data'}).click();
  await expect(page).toHaveURL(/\/add-data/);
  await expect(layer).toHaveCount(0);
});
