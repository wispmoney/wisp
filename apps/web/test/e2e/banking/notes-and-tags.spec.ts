import type {Locator, Page, Request} from '@playwright/test';
import {
  TAG_NAME_MAX_LENGTH,
  type TagSaveRequest,
  type TagUpdateRequest,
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
  settingsDialog,
  test,
  transactionDetails,
  transactionList,
  transactionRow,
} from '../../fixtures';
import {expectAccessible} from '../../utils/accessibility';
import {errorReply, fulfillError, holdRequests} from '../../utils/api-mocks';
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
const ROME_2026: TestTagInput = {name: 'Rome 2026', color: 'teal'};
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
const propertyRow = (scope: Locator, label: string) =>
  scope
    .locator('div')
    .filter({has: scope.page().getByRole('term').getByText(label, {exact: true})})
    .last();

test.describe('notes and tags', () => {
  // Playwright: page.route misses requests a service worker answers.
  test.use({serviceWorkers: 'block'});

  test('adds a note to a row on a phone, and the row says it has a note', async ({
    page,
    bankData,
  }) => {
    await addPayments(bankData);
    await page.setViewportSize({width: 390, height: 844});
    await page.goto('/transactions');

    await rowButton(page, 'Example Hotel').click();
    await saveNote(page, 'Two nights');
    const details = transactionDetails(page);
    await animationsSettled(details.root);
    await expectAccessible(page);
    await details.close.click();
    await expect(rowButton(page, 'Example Hotel')).toHaveAccessibleName(/, note: Two nights /);
  });

  test.describe('on a computer', () => {
    test.use({viewport: {width: 1440, height: 900}});

    test("a row's signs say what they are under the pointer, and all together a moment after keyboard focus until Escape", async ({
      page,
      bankData,
    }) => {
      const note = 'Two nights, breakfast included';
      await bankData({
        accounts: [
          {
            transactionsFetchedThrough: '2026-10-12',
            transactions: [
              {
                amount: '-240.00',
                bookingDate: null,
                transactionDate: '2026-10-12',
                pending: true,
                description: 'Example Hotel',
                note,
                tags: [ROME_TRIP, ITALY],
              },
              {amount: '-18.00', bookingDate: '2026-10-11', description: 'Example Museum'},
            ],
          },
        ],
      });
      await page.goto('/transactions');
      const hotel = transactionRow(page, 'Example Hotel');
      const bubble = page.locator('[data-layer=tooltip]');
      await expect(hotel.open).toHaveAccessibleName(
        new RegExp(`, pending, note: ${note}, tagged Italy, Rome trip `),
      );
      for (const [kind, says] of [
        ['pending', 'Pending'],
        ['note', note],
        ['tags', 'ItalyRome trip'],
      ]) {
        await hotel.open.locator(`[data-sign=${kind}]`).filter({visible: true}).hover();
        await expect(bubble).toHaveText(says);
        await page.mouse.move(0, 0);
        await expect(bubble).toHaveCount(0);
      }

      const details = transactionDetails(page);
      await rowButton(page, 'Example Museum').click();
      await expect(details.heading('Example Museum')).toBeVisible();
      await hotel.open.focus();
      await page.keyboard.press('Shift+Tab');
      await page.keyboard.press('Tab');
      await expect(hotel.open).toBeFocused();
      await expect(bubble).toHaveText(`Pending${note}ItalyRome trip`);
      await expect(page.getByRole('tooltip')).toHaveCount(0);
      await page.keyboard.press('Escape');
      await expect(bubble).toHaveCount(0);
      await expect(details.heading('Example Museum')).toBeVisible();
      await expect(hotel.open).toBeFocused();
    });

    test('tags the rows picked for a bulk edit with a new tag', async ({page, bankData}) => {
      await addPayments(bankData);
      await page.goto('/transactions');

      await page.getByRole('checkbox', {name: 'Select Example Hotel'}).click();
      await page.getByRole('checkbox', {name: 'Select Example Railways'}).click();
      const bulk = bulkEditing(page);
      await expect(bulk.count).toHaveText('2 selected');
      await bulk.tag.click();
      await page.getByRole('combobox', {name: 'Find or add a tag'}).fill('Rome trip');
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

    test('tags a row from its details with a new tag in the next colour, on Try again after a refusal', async ({
      page,
      bankData,
    }) => {
      await addPayments(bankData, {'Example Hotel': [ROME_TRIP], 'Example Railways': [ROME_TRIP]});
      await page.goto('/transactions');
      const details = transactionDetails(page);

      await rowButton(page, 'Example Museum').click();
      await details.tags.click();
      await details.findTag.fill('Italy');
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

  test.describe('a tag in Settings', () => {
    const tagSettings = async (page: Page) => {
      await page.goto('/settings/tags');
      const settings = settingsDialog(page).root;
      const edit = page.getByRole('dialog', {name: 'Edit tag', exact: true});
      return {settings, edit, colour: (label: string) => edit.getByRole('radio', {name: label})};
    };

    test.describe('editing', () => {
      test.beforeEach(async ({bankData}) => {
        await addPayments(bankData, {
          'Example Hotel': [ROME_TRIP],
          'Example Railways': [ROME_TRIP],
          'Example Museum': [ITALY],
        });
      });

      const renameAndRecolour = async (page: Page) => {
        const tags = await tagSettings(page);
        const tag = tags.settings.getByRole('button', {name: /^Rome trip/});
        await tag.click();
        const name = tags.edit.getByRole('textbox', {name: 'Name'});
        await name.fill('Rome 2026');
        await tags.colour('Teal').click();
        return {...tags, tag, name};
      };

      test('opens each tag with its colour, and Cancel closes it', async ({page}) => {
        const {settings, edit, colour} = await tagSettings(page);
        await settings.getByRole('button', {name: /^Italy/}).click();
        await expect(colour('Orange')).toBeChecked();
        await edit.getByRole('button', {name: 'Cancel'}).click();
        await expect(edit).toBeHidden();
        const tag = settings.getByRole('button', {name: /^Rome trip/});
        await expect(tag).toContainText('2 transactions');
        await tag.click();
        await expect(colour('Blue')).toBeChecked();
        await expectAccessible(page);
      });

      test('keeps a rename and recolour in the form when saving fails, says so once, and saves them on a second try', async ({
        page,
      }) => {
        const {edit, name, colour} = await renameAndRecolour(page);
        await errorReply(page, '**/tags/*', {method: 'PATCH'});
        await edit.getByRole('button', {name: 'Save'}).click();
        await expect(edit.getByRole('alert')).toHaveText("Couldn't save the tag. Try again.");
        expect(
          await countAfterToasts(page, page.getByText("Couldn't save the tag. Try again.")),
        ).toBe(1);
        await expect(name).toHaveValue('Rome 2026');
        await expect(colour('Teal')).toBeChecked();
        await page.unroute('**/tags/*');
        await edit.getByRole('button', {name: 'Save'}).click();
        await expect(edit).toBeHidden();
        expect((await savedTags(page)).find((tag) => tag.name === 'Rome 2026')?.color).toBe('teal');
      });

      test('saves a rename and recolour while the form is closed, and opens with the saved values', async ({
        page,
      }) => {
        const {settings, edit, colour, tag, name} = await renameAndRecolour(page);
        const release = await holdRequests(page, '**/tags/*', {method: 'PATCH'});
        try {
          await edit.getByRole('button', {name: 'Save'}).click();
          await settingsDialog(page).closeForm.click();
          await expect(edit).toBeHidden();
          await tag.click();
          await expect(edit.getByRole('button', {name: 'Saving…'})).toBeDisabled();
        } finally {
          release();
        }
        await expect(edit.getByRole('button', {name: 'Save'})).toBeEnabled();
        await expect(name).toHaveValue('Rome 2026');
        await expect(colour('Teal')).toBeChecked();
        await edit.getByRole('button', {name: 'Cancel'}).click();
        await expect(edit).toBeHidden();
        await page.unroute('**/tags/*');
        const renamed = settings.getByRole('button', {name: /^Rome 2026/});
        await expect(renamed).toContainText('2 transactions');
        await expect(renamed).toBeFocused();
        await renamed.click();
        await expect(colour('Teal')).toBeChecked();
      });
    });

    test('saves a colour under the name a rename elsewhere gave, and the Transactions filter follows the name', async ({
      page,
      bankData,
    }) => {
      const romeTrip = {...ROME_TRIP, color: 'teal'} satisfies TestTagInput;
      await addPayments(bankData, {
        'Example Hotel': [romeTrip],
        'Example Railways': [romeTrip],
      });
      const id = await tagId(page, 'Rome trip');
      const renameElsewhere = async (name: string) => {
        const response = await page.request.patch(`${API_URL}/tags/${id}`, {
          data: {name} satisfies TagUpdateRequest,
          headers: APP_ORIGIN_HEADERS,
        });
        expect(response.ok()).toBe(true);
      };
      await page.goto(`/transactions?tagIds=${encodeURIComponent(JSON.stringify([id]))}`);
      await expect(filterChip(page, 'Rome trip')).toBeVisible();
      await renameElsewhere('Rome 2026');

      const {settings, edit, colour} = await tagSettings(page);
      await settings.getByRole('button', {name: /^Rome 2026/}).click();
      await renameElsewhere('Rome 2026 trip');
      const reread = page.waitForResponse(
        (response) => response.request().method() === 'GET' && response.url().endsWith('/tags'),
      );
      await page.evaluate(() => window.dispatchEvent(new Event('visibilitychange')));
      await reread;
      await colour('Blue').click();
      await edit.getByRole('button', {name: 'Save'}).click();
      await expect(edit).toBeHidden();
      await expect(settings.getByRole('button', {name: /^Rome 2026 trip/})).toBeVisible();
      expect(await savedTags(page)).toEqual([
        expect.objectContaining({name: 'Rome 2026 trip', color: 'blue'}),
      ]);
      await renameElsewhere('Rome 2026');

      await page.goBack();
      await expect(filterChip(page, 'Rome 2026')).toBeVisible();
      await expect(rowButton(page, 'Example Hotel')).toHaveAccessibleName(/tagged Rome 2026/);
    });

    const openMerge = async (page: Page) => {
      const tags = await tagSettings(page);
      await tags.settings.getByRole('button', {name: /^Rome 2026/}).click();
      await tags.edit.getByRole('button', {name: 'Merge into another tag'}).click();
      const dialog = page.getByRole('dialog', {name: 'Merge tag', exact: true});
      return {
        ...tags,
        dialog,
        confirm: dialog.getByRole('button', {name: 'Merge tag', exact: true}),
        result: propertyRow(dialog, 'Result'),
        chooseItaly: async () => {
          await dialog.getByRole('button', {name: /^Merge into /}).click();
          await page.getByRole('option', {name: 'Italy'}).click();
        },
      };
    };

    test.describe('merging', () => {
      test.beforeEach(async ({bankData}) => {
        await addPayments(bankData, {
          'Example Bakery': [ITALY],
          'Example Hotel': [ROME_2026],
          'Example Railways': [ROME_2026],
          'Example Museum': [ITALY],
        });
      });

      test('asks for a tag to merge into, and offers every tag but the one merged', async ({
        page,
      }) => {
        const {dialog, confirm} = await openMerge(page);
        await confirm.click();
        await expect(dialog.getByRole('alert').filter({hasText: /./})).toHaveText('Choose a tag.');
        expect(await countAfterToasts(page, page.getByText('Choose a tag.'))).toBe(1);
        await dialog.getByRole('button', {name: /^Merge into /}).click();
        await expect(page.getByRole('option', {name: 'Italy'})).toBeVisible();
        await expect(page.getByRole('option', {name: 'Rome 2026'})).toBeHidden();
      });

      test('offers to count the result again when counting it fails', async ({page}) => {
        const {dialog, confirm, result} = await openMerge(page);
        await dialog.getByRole('button', {name: /^Merge into /}).click();
        await errorReply(page, '**/bank-transactions/totals*');
        await page.clock.install();
        await page.getByRole('option', {name: 'Italy'}).click();
        const countFailure = dialog.getByRole('alert').filter({hasText: "Couldn't count"});
        await expect
          .poll(async () => {
            await page.clock.fastForward(2_000);
            return countFailure.count();
          })
          .toBe(1);
        await expect(confirm).toBeEnabled();
        await expect(result).toContainText('Italy');
        expect(await countAfterToasts(page, page.getByText(/^Couldn't count/))).toBe(1);
        await expect(result).not.toContainText('transaction');
        await page.unroute('**/bank-transactions/totals*');
        await countFailure.getByRole('button', {name: 'Try again'}).click();
        await expect(countFailure).toBeHidden();
        await expect(result).toContainText('4 transactions');
        await expect(dialog.getByText('Rome 2026 will be deleted.')).toBeVisible();
        await expectAccessible(page);
      });

      test('says once when a merge fails, locks the tag while the merge saves, then merges it', async ({
        page,
      }) => {
        const {settings, edit, dialog, confirm, result, chooseItaly} = await openMerge(page);
        await chooseItaly();
        await expect(result).toContainText('4 transactions');
        await errorReply(page, '**/tags/*/merge');
        await confirm.click();
        await expect(dialog.getByRole('alert').filter({hasText: /./})).toHaveText(
          "Couldn't merge the tags. Try again.",
        );
        expect(
          await countAfterToasts(page, page.getByText("Couldn't merge the tags. Try again.")),
        ).toBe(1);
        await page.unroute('**/tags/*/merge');
        const releaseMerge = await holdRequests(page, '**/tags/*/merge');
        try {
          await confirm.click();
          await settingsDialog(page).closeForm.click();
          await expect(dialog).toBeHidden();
          await settings.getByRole('button', {name: /^Rome 2026/}).click();
          await expect(edit.getByRole('button', {name: 'Merge into another tag'})).toBeDisabled();
          await expect(edit.getByRole('button', {name: 'Delete tag'})).toBeDisabled();
          await expect(edit.getByRole('button', {name: 'Save', exact: true})).toBeDisabled();
        } finally {
          releaseMerge();
        }
        await expect(page.getByText('Merged Rome 2026 into Italy')).toBeVisible();
        await expect(edit).toBeHidden();
        await expect(settings.getByRole('button', {name: /^Italy/})).toContainText(
          '4 transactions',
        );
        await expect(settings.getByRole('button', {name: /^Rome 2026/})).toBeHidden();
      });
    });

    test('the only tag offers no merge', async ({page, bankData}) => {
      await addPayments(bankData, {'Example Museum': [ITALY]});
      const {settings, edit} = await tagSettings(page);
      await settings.getByRole('button', {name: /^Italy/}).click();
      await expect(edit.getByRole('button', {name: 'Delete tag'})).toBeVisible();
      await expect(edit.getByRole('button', {name: 'Merge into another tag'})).toHaveCount(0);
    });

    test('a failed delete says so once and keeps the tag open', async ({page, bankData}) => {
      await addPayments(bankData, {
        'Example Bakery': [ITALY],
        'Example Hotel': [ITALY],
        'Example Railways': [ITALY],
        'Example Museum': [ITALY],
      });
      const {settings, edit} = await tagSettings(page);
      await settings.getByRole('button', {name: /^Italy/}).click();
      await edit.getByRole('button', {name: 'Delete tag'}).click();
      const confirmation = page.getByRole('alertdialog');
      await expect(confirmation.getByRole('heading', {name: 'Delete tag'})).toBeVisible();
      await expect(confirmation).toContainText(
        'Delete Italy? It will be removed from 4 transactions.',
      );
      await errorReply(page, `${API_URL}/tags/*`, {method: 'DELETE'});
      await confirmation.getByRole('button', {name: 'Delete tag'}).click();
      await expect(confirmation.getByRole('alert')).toHaveText(
        "Couldn't delete the tag. Try again.",
      );
      expect(
        await countAfterToasts(page, page.getByText("Couldn't delete the tag. Try again.")),
      ).toBe(1);
      await page.unroute(`${API_URL}/tags/*`);
      await page.keyboard.press('Escape');
      await expect(confirmation).toBeHidden();
      await expect(edit).toBeVisible();
      await edit.getByRole('button', {name: 'Cancel'}).click();
      await expect(edit).toBeHidden();
    });
  });

  test('creates a tag in Settings with a name and a colour, and keeps the form open when the save fails or the name is taken', async ({
    page,
    freshAccount: _account,
  }) => {
    await page.goto('/settings/tags');
    const settings = settingsDialog(page).root;
    await expect(
      settings.getByText('No tags yet. Create one here or from a transaction.'),
    ).toBeVisible();
    const newTag = settings.getByRole('button', {name: 'New tag', exact: true});
    const form = page.getByRole('dialog', {name: 'New tag', exact: true});
    const name = form.getByRole('textbox', {name: 'Name'});
    const create = form.getByRole('button', {name: 'Create tag', exact: true});
    await newTag.click();
    await expect(name).toBeFocused();
    await expect(form.getByRole('radio', {name: 'Blue'})).toBeChecked();
    await create.click();
    await expect(form.getByRole('alert').filter({hasText: /./})).toHaveText('Enter a name.');
    expect(await countAfterToasts(page, page.getByText('Enter a name.'))).toBe(1);
    await expectAccessible(page);

    await name.fill('Example trip');
    await form.getByRole('radio', {name: 'Teal'}).click();
    const release = await holdRequests(page, `${API_URL}/tags`, {
      method: 'POST',
      then: (route) => fulfillError(route, 500, 'Example failure'),
    });
    try {
      await create.click();
      await expect(form.getByRole('button', {name: 'Creating…'})).toBeDisabled();
      await expect(name).toBeDisabled();
    } finally {
      release();
    }
    await expect(form.getByRole('alert')).toHaveText("Couldn't create the tag. Try again.");
    expect(
      await countAfterToasts(page, page.getByText("Couldn't create the tag. Try again.")),
    ).toBe(1);
    await expect(name).toHaveValue('Example trip');
    await page.unroute(`${API_URL}/tags`);
    await create.click();
    await expect(form).toBeHidden();
    await expect(newTag).toBeFocused();
    const tag = settings.getByRole('button', {name: /^Example trip/});
    await expect(tag).toContainText('0 transactions');
    await tag.click();
    const edit = page.getByRole('dialog', {name: 'Edit tag', exact: true});
    await expect(edit.getByRole('radio', {name: 'Teal'})).toBeChecked();
    await edit.getByRole('button', {name: 'Delete tag'}).click();
    const confirmation = page.getByRole('alertdialog');
    await expect(confirmation).toContainText('Delete Example trip? No transactions have it.');
    await expect(confirmation.getByRole('button', {name: 'Cancel'})).toBeFocused();
    await page.keyboard.press('Escape');
    await edit.getByRole('button', {name: 'Cancel'}).click();

    await newTag.click();
    await name.fill('example TRIP');
    await create.click();
    await expect(form.getByRole('alert').filter({hasText: /./})).toHaveText(
      'You already have a tag with this name.',
    );
    expect(
      await countAfterToasts(page, page.getByText('You already have a tag with this name.')),
    ).toBe(1);
    await form.getByRole('button', {name: 'Cancel'}).click();
    await expect(form).toBeHidden();
    await expect(settings.getByRole('listitem').filter({hasText: 'transactions'})).toHaveCount(1);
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
        'Return ticket for the Example Conference, second class, booked with a long reference',
      );
      await expectNoHorizontalOverflow(page);
      const box = (await details.tags.boundingBox())!;
      expect(box.x + box.width).toBeLessThanOrEqual(320);

      await details.close.click();
      await expect(details.root).toBeHidden();
      await expect(rowButton(page, 'Example Railways')).toHaveAccessibleName(
        new RegExp(`, note: Return ticket .*reference, tagged ${LONG_TAG}`),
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

    test(`Escape in the Tags step on a 320 px phone in ${colorScheme} goes back to the transaction without saving`, async ({
      page,
      bankData,
    }) => {
      const {statuses, details} = await openTagsStep(page, bankData);
      expect(statuses).toEqual([201, 201]);
      const saves = recordTagSaves(page);
      await details.option('Example trip').click();
      await animationsSettled(details.root);
      await page.keyboard.press('Escape');
      await expect(details.step).toHaveText('Transaction');
      await expect(details.tags).toHaveText('TagsAdd tag');
      expect(saves).toEqual([]);
    });
  }
});
