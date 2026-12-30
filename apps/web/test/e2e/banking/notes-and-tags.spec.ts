import type {Locator, Page, Request} from '@playwright/test';
import {
  TAG_NAME_MAX_LENGTH,
  type TagSaveRequest,
  type TagWithCount,
  type TestBankDataRequest,
  type TestBankDataResponse,
  type TestTagInput,
} from '@wisp/contracts';

import {
  API_URL,
  APP_ORIGIN_HEADERS,
  bulkEditing,
  expect,
  filterPanel,
  notice,
  test,
  transactionDetails,
  transactionList,
  transactionRow,
} from '../../fixtures';
import {expectAccessible} from '../../utils/accessibility';
import {errorReply, fulfillError, holdRequests} from '../../utils/api-mocks';
import {expectEscapeClears} from '../../utils/keyboard';
import {
  animationsSettled,
  boxOf,
  expectNoHorizontalOverflow,
  expectTheme,
  layoutShifts,
  storeTheme,
  visibleText,
} from '../../utils/layout';
import {countAfterToasts, toasts} from '../../utils/toasts';
import {saveNote} from '../../utils/transaction-details';
import {filterChip} from '../../utils/transaction-filters';

const PAYMENTS = [
  {name: 'Example Bakery', amount: '12.00', day: '2026-09-20'},
  {name: 'Example Hotel', amount: '240.00', day: '2026-10-10'},
  {name: 'Example Railways', amount: '60.50', day: '2026-10-11'},
  {name: 'Example Museum', amount: '18.00', day: '2026-10-12'},
] as const;

async function addPayments(
  bankData: (data: TestBankDataRequest) => Promise<TestBankDataResponse>,
  tags: Partial<Record<(typeof PAYMENTS)[number]['name'], TestTagInput[]>> = {},
) {
  await bankData({
    accounts: [
      {
        iban: 'NL91ABNA0417164300',
        transactionsFetchedThrough: '2026-10-12',
        transactions: PAYMENTS.map(({name, amount, day}) => ({
          amount: `-${amount}`,
          bookingDate: day,
          description: name,
          tags: tags[name],
        })),
      },
    ],
  });
}

const LONG_TAG = 'A rather long tag name for work';
const ROME_TRIP: TestTagInput = {name: 'Rome trip', color: 'blue'};
const ITALY: TestTagInput = {name: 'Italy', color: 'orange'};

function recordTagSaves(page: Page) {
  const saves: ('sent' | 'finished')[] = [];
  const isTagSave = (request: Request) =>
    request.method() !== 'GET' && /\/bank-transactions\/[^/]+\/tags$/.test(request.url());
  page.on('request', (request) => {
    if (isTagSave(request)) saves.push('sent');
  });
  page.on('requestfinished', (request) => {
    if (isTagSave(request)) saves.push('finished');
  });
  return saves;
}

async function savedTags(page: Page) {
  return (await (await page.request.get(`${API_URL}/tags`)).json()) as TagWithCount[];
}

async function tagId(page: Page, name: string) {
  return (await savedTags(page)).find((tag) => tag.name === name)!.id;
}

const rowButton = (page: Page, name: string) => transactionRow(page, name).open;
const optionFits = (option: Locator) =>
  option.evaluate((element) =>
    [element, ...element.querySelectorAll('span')].every(
      (part) => part.getBoundingClientRect().right <= 320,
    ),
  );

test.describe('notes and tags', () => {
  // Playwright: page.route misses requests a service worker answers.
  test.use({serviceWorkers: 'block'});

  test('adds a note to a row on a phone, and the row says it has a note, on Home too', async ({
    page,
    bankData,
  }) => {
    await addPayments(bankData);
    await page.setViewportSize({width: 390, height: 844});
    await page.goto('/');
    const onHome = page.getByRole('main').getByRole('link', {name: /^Example Hotel/});
    await expect(onHome).toHaveAccessibleName(/^(?!.*note:)/);
    const pages = page.getByRole('navigation');
    await pages.getByRole('link', {name: 'Transactions'}).click();

    await rowButton(page, 'Example Hotel').click();
    await saveNote(page, 'Two nights');
    const details = transactionDetails(page);
    await animationsSettled(details.root);
    await expectAccessible(page);
    await details.close.click();
    await expect(rowButton(page, 'Example Hotel')).toHaveAccessibleName(/, note: Two nights /);
    await pages.getByRole('link', {name: 'Home'}).click();
    await expect(onHome).toHaveAccessibleName(/, note: Two nights /);
  });

  test.describe('on a computer', () => {
    const DESKTOP = {width: 1440, height: 900};
    test.use({viewport: DESKTOP});

    const expectKeptAcrossWidths = async (
      page: Page,
      search: Locator,
      layer: Locator,
      typed: string,
    ) => {
      await page.setViewportSize({width: 390, height: 844});
      await expect(layer).toHaveAttribute('data-layer', 'sheet');
      await expect(search).toHaveValue(typed);
      await expect(layer.getByRole('button', {name: `Add "${typed}"`})).toBeVisible();
      await page.setViewportSize(DESKTOP);
      await expect(layer).not.toHaveAttribute('data-layer', 'sheet');
      await expect(search).toHaveValue(typed);
    };

    test('tags the rows picked for a bulk edit with a new tag, half typed as the window goes to phone width and back', async ({
      page,
      bankData,
    }) => {
      await addPayments(bankData);
      await page.goto('/transactions');

      await page.getByRole('checkbox', {name: 'Select Example Hotel'}).click();
      await page.getByRole('checkbox', {name: 'Select Example Railways'}).click();
      const bulk = bulkEditing(page);
      await expect(bulk.count).toHaveText('2 selected');
      await bulk.tag.click();
      const search = bulk.sheet.getByRole('combobox', {name: 'Find or add a tag'});
      await search.fill('Rome tr');
      await expectKeptAcrossWidths(page, search, bulk.sheet, 'Rome tr');
      await search.press('End');
      await search.pressSequentially('ip');
      await expectAccessible(page);
      await bulk.sheet.getByRole('button', {name: 'Add "Rome trip"'}).click();
      await expect(bulk.option('Rome trip')).toHaveAttribute('aria-selected', 'true');
      await bulk.save.click();
      await expect(notice(page).root).toContainText('2 transactions tagged with Rome trip');
      await expect(bulk.bar).toHaveCount(0);
      await expect(rowButton(page, 'Example Hotel')).toHaveAccessibleName(/tagged Rome trip/);
      await expect(rowButton(page, 'Example Railways')).toHaveAccessibleName(/tagged Rome trip/);
      await expect(rowButton(page, 'Example Museum')).not.toHaveAccessibleName(/tagged/);
      expect((await savedTags(page)).map(({name, color}) => ({name, color}))).toEqual([
        {name: 'Rome trip', color: 'blue'},
      ]);
    });

    test('tags a row from its details with a new tag in the next colour, half typed as the window goes to phone width and back, on Try again after a refusal', async ({
      page,
      bankData,
    }) => {
      await addPayments(bankData, {'Example Hotel': [ROME_TRIP], 'Example Railways': [ROME_TRIP]});
      await page.goto('/transactions');
      const details = transactionDetails(page);

      await rowButton(page, 'Example Museum').click();
      await details.tags.click();
      await details.findTag.fill('Ita');
      await expectKeptAcrossWidths(page, details.findTag, details.root, 'Ita');
      await details.findTag.press('End');
      await details.findTag.pressSequentially('ly');
      await errorReply(page, '**/tags', {method: 'POST', times: 1});
      await animationsSettled(details.root);
      const [field, plus] = await Promise.all([
        boxOf(details.findTag.locator('xpath=ancestor::*[@data-field][1]')),
        boxOf(details.button('Add "Italy"').locator('svg')),
      ]);
      expect(layoutShifts(field.x, plus.x), "the plus starts at the field's edge").toEqual([]);
      const place = await boxOf(details.button('Add "Italy"'));
      await details.button('Add "Italy"').click();
      const retry = details.button("Couldn't add · Try again");
      await expect(details.root.getByRole('alert')).toHaveText(
        "Couldn't create the tag. Try again.",
      );
      expect(await countAfterToasts(page, details.root.getByRole('alert'))).toBe(1);
      expect((await boxOf(retry)).y).toBe(place.y);
      expect(await countAfterToasts(page, toasts(page))).toBe(0);
      await retry.click();
      await expect(details.option('Italy')).toHaveAttribute('aria-selected', 'true');
      await details.button('Save tags').click();
      await expect(details.tags).toHaveText('TagsItaly');
      await details.close.click();
      await expect(rowButton(page, 'Example Museum')).toHaveAccessibleName(/tagged Italy/);
      expect((await savedTags(page)).find((tag) => tag.name === 'Italy')?.color).toBe('orange');
    });

    test('a refused new tag says which one it was when the search text changed meanwhile', async ({
      page,
      bankData,
    }) => {
      await addPayments(bankData);
      await page.goto('/transactions');
      const details = transactionDetails(page);
      await rowButton(page, 'Example Museum').click();
      await details.tags.click();
      await details.findTag.fill('Italy');
      const release = await holdRequests(page, '**/tags', {
        method: 'POST',
        then: (route) => fulfillError(route, 500),
      });
      try {
        await details.button('Add "Italy"').click();
        await expect.poll(() => release.held.length).toBe(1);
        await details.findTag.fill('It');
      } finally {
        release();
      }
      await expect(toasts(page)).toHaveText("Couldn't create the tag. Try again.Italy");
      expect(await countAfterToasts(page, toasts(page))).toBe(1);
    });

    test('tags a row from its details with a tag another row has', async ({page, bankData}) => {
      await addPayments(bankData, {'Example Museum': [ITALY]});
      await page.goto('/transactions');
      const details = transactionDetails(page);

      await rowButton(page, 'Example Bakery').click();
      await details.tags.click();
      await details.option('Italy').click();
      await details.button('Save tags').click();
      await expect(details.tags).toHaveText('TagsItaly');
      await details.close.click();
      await expect(rowButton(page, 'Example Bakery')).toHaveAccessibleName(/tagged Italy/);
    });

    for (const {name, leave} of [
      {name: 'going Back', leave: (page: Page) => transactionDetails(page).back.click()},
      {
        name: 'closing the transaction and opening it again',
        leave: async (page: Page) => {
          await transactionDetails(page).close.click();
          await rowButton(page, 'Example Museum').click();
        },
      },
    ])
      test(`a tag created after ${name} stays out of the next edit`, async ({page, bankData}) => {
        await addPayments(bankData, {'Example Hotel': [ROME_TRIP]});
        await page.goto('/transactions');
        const details = transactionDetails(page);
        await rowButton(page, 'Example Museum').click();
        await details.tags.click();
        await details.findTag.fill('Italy');
        const release = await holdRequests(page, '**/tags', {
          when: (request) => request.method() === 'POST',
        });
        const created = page.waitForResponse(
          (response) => response.request().method() === 'POST' && response.url().endsWith('/tags'),
        );
        try {
          await details.button('Add "Italy"').click();
          await expect.poll(() => release.held.length).toBe(1);
          await leave(page);
          await expect(details.step).toHaveText('Transaction');
        } finally {
          release();
        }
        await (await created).finished();
        expect((await savedTags(page)).map((tag) => tag.name)).toContain('Italy');
        await details.tags.click();
        await expect(details.option('Italy')).toHaveAttribute('aria-selected', 'false');
        await expect(details.button('Save tags')).toBeDisabled();
      });

    test('filters by a tag with its total, and keeps the filter after a reload', async ({
      page,
      bankData,
    }) => {
      await addPayments(bankData, {
        'Example Hotel': [ROME_TRIP],
        'Example Railways': [ROME_TRIP],
        'Example Museum': [ITALY],
      });
      const romeTrip = await tagId(page, 'Rome trip');
      await page.goto('/transactions');

      const panel = await filterPanel(page).open('Tags');
      const filtered = page.waitForResponse((response) => {
        const url = new URL(response.url());
        return (
          url.pathname.endsWith('/bank-transactions') &&
          url.searchParams.getAll('filter[tagIds][]').includes(romeTrip)
        );
      });
      await panel.getByRole('option', {name: /Rome trip/}).click();
      await expect(filterChip(page, 'Rome trip')).toBeHidden();
      await filterPanel(page).close();
      expect((await filtered).ok()).toBe(true);
      await expect(filterChip(page, 'Rome trip')).toBeVisible();
      const totals = transactionList(page).totals;
      await expect.poll(() => visibleText(totals)).toContain('Spending €300.50');
      const rows = transactionList(page).rows.getByRole('checkbox');
      await expect(rows).toHaveCount(2);
      await expect(rows.nth(0)).toHaveAccessibleName('Select Example Railways');
      await expect(rows.nth(1)).toHaveAccessibleName('Select Example Hotel');
      await expectAccessible(page);

      await page.reload();
      await expect(filterChip(page, 'Rome trip')).toBeVisible();
      await expect.poll(() => visibleText(totals)).toContain('Spending €300.50');
      await expect(rowButton(page, 'Example Hotel')).toBeVisible();
      await expect(rowButton(page, 'Example Railways')).toBeVisible();
      await expect(rowButton(page, 'Example Museum')).toBeHidden();
    });

    test('opens a tag total from Trends as the rows with that tag in Transactions', async ({
      page,
      bankData,
    }) => {
      await addPayments(bankData, {
        'Example Bakery': [ITALY],
        'Example Hotel': [ITALY],
        'Example Railways': [ITALY],
        'Example Museum': [ITALY],
      });
      await page.goto('/trends?period=2026-10-01&by=tag');
      const tagged = page.getByRole('region', {name: 'By tag'}).getByRole('listitem');
      await expect(tagged).toHaveCount(1);
      await expect(tagged).toContainText(/^Italy100%€318\.50/);
      const italy = await tagId(page, 'Italy');
      const listRequest = page.waitForRequest(
        (request) =>
          new URL(request.url()).pathname.endsWith('/bank-transactions') &&
          new URL(request.url()).searchParams.has('filter[tagIds][]'),
      );
      await tagged.getByRole('link').click();
      const sent = new URL((await listRequest).url()).searchParams;
      expect(sent.getAll('filter[tagIds][]')).toEqual([italy]);
      expect(sent.get('filter[date][from]')).toBe('2026-10-01');
      expect(sent.get('filter[date][to]')).toBe('2026-10-12');
      await expect(filterChip(page, 'Italy')).toBeVisible();
      await expect
        .poll(() => visibleText(transactionList(page).totals))
        .toContain('Spending €318.50');
      const payments = page.getByRole('button', {name: /^Example .*tagged Italy/});
      await expect(payments).toHaveCount(3);
      expect(
        await payments.evaluateAll((rows) => rows.map((row) => row.textContent ?? '')),
      ).toEqual([
        expect.stringContaining('Example Museum'),
        expect.stringContaining('Example Railways'),
        expect.stringContaining('Example Hotel'),
      ]);
    });
  });

  for (const colorScheme of ['light', 'dark'] as const) {
    const openTagsStep = async (
      page: Page,
      bankData: (data: TestBankDataRequest) => Promise<TestBankDataResponse>,
    ) => {
      await addPayments(bankData);
      const longest = 'W'.repeat(TAG_NAME_MAX_LENGTH);
      const created = await Promise.all(
        [longest, 'Example trip'].map((name) =>
          page.request.post(`${API_URL}/tags`, {
            data: {name} satisfies TagSaveRequest,
            headers: APP_ORIGIN_HEADERS,
          }),
        ),
      );
      const statuses = created.map((response) => response.status());
      await storeTheme(page, colorScheme);
      await page.setViewportSize({width: 320, height: 640});
      await page.goto('/transactions');
      await expectTheme(page, colorScheme);

      await rowButton(page, 'Example Railways').click();
      const details = transactionDetails(page);
      await details.tags.click();
      await expect(details.step).toHaveText('Tags');
      return {statuses, longest, details};
    };

    test(`the Tags step on a 320 px phone in ${colorScheme} fits the longest tag and a new one without sideways scroll`, async ({
      page,
      bankData,
    }) => {
      const {statuses, longest, details} = await openTagsStep(page, bankData);
      expect(statuses).toEqual([201, 201]);
      await animationsSettled(details.root);
      await expect(details.findTag).not.toBeFocused();
      await expect(details.option(longest)).toBeVisible();
      expect(await optionFits(details.option(longest))).toBe(true);

      await details.findTag.fill(LONG_TAG);
      await details.button(`Add "${LONG_TAG}"`).click();
      await expect(details.option(LONG_TAG)).toBeVisible();
      expect(await optionFits(details.option(LONG_TAG))).toBe(true);
      await expectNoHorizontalOverflow(page);
      await expectAccessible(page);
    });

    test(`tags a row from its sheet on a 320 px phone in ${colorScheme} in one save, and the row says it has a note and tags`, async ({
      page,
      bankData,
    }) => {
      const {statuses, longest, details} = await openTagsStep(page, bankData);
      expect(statuses).toEqual([201, 201]);
      const saves = recordTagSaves(page);
      await details.findTag.fill(LONG_TAG);
      await details.button(`Add "${LONG_TAG}"`).click();
      await expect(details.option(LONG_TAG)).toHaveAttribute('aria-selected', 'true');
      await details.findTag.fill('');
      for (const name of [longest, 'Example trip']) await details.option(name).click();
      expect(saves).toEqual([]);
      await details.button('Save tags').click();
      await expect(details.step).toHaveText('Transaction');
      for (const name of [LONG_TAG, longest, 'Example trip'])
        await expect(details.tags).toContainText(name);
      await expect.poll(() => saves).toEqual(['sent', 'finished']);
      await saveNote(
        page,
        'Return ticket for the Example Conference, second class, with a seat by the window and a bicycle, to be paid back by the organisers, booked with a long reference',
      );
      const icon = await boxOf(details.note.locator('svg'));
      const text = await boxOf(details.note.getByText('Return ticket'));
      expect(text.x - (icon.x + icon.width)).toBeGreaterThan(4);
      await expectNoHorizontalOverflow(page);
      const box = (await details.tags.boundingBox())!;
      expect(box.x + box.width).toBeLessThanOrEqual(320);

      await details.close.click();
      await expect(details.root).toBeHidden();
      await expect(rowButton(page, 'Example Railways')).toHaveAccessibleName(
        new RegExp(`, note: Return ticket .* bicycle, to…, tagged ${LONG_TAG}`),
      );
      const row = transactionRow(page, 'Example Railways');
      await expect(row.line.locator('[data-sign=note] svg')).toBeVisible();
      await expect(row.line.locator('[data-sign=tags]')).toHaveText('3');
      await expect(
        transactionList(page).rows.filter({
          has: page.getByRole('button', {name: /, (note:|tagged)/}),
        }),
      ).toHaveCount(1);
      await expectNoHorizontalOverflow(page);
    });

    test(`Escape in the Tags step on a 320 px phone in ${colorScheme} clears the search, then goes back to the transaction without saving`, async ({
      page,
      bankData,
    }) => {
      const {statuses, details} = await openTagsStep(page, bankData);
      expect(statuses).toEqual([201, 201]);
      const saves = recordTagSaves(page);
      await details.option('Example trip').click();
      await animationsSettled(details.root);
      await details.findTag.fill('trip');
      await expectEscapeClears(details.findTag);
      await expect(details.step).toHaveText('Tags');
      await page.keyboard.press('Escape');
      await expect(details.step).toHaveText('Transaction');
      await expect(details.tags).toHaveText('TagsAdd tag');
      expect(saves).toEqual([]);
    });
  }
});
