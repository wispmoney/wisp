import type {Locator, Page} from '@playwright/test';
import {TAG_COLORS, type TagSaveRequest, type TestBankDataRequest} from '@wisp/contracts';

import {paid} from '../../data/home-bank-data.data';
import {
  API_URL,
  APP_ORIGIN_HEADERS,
  expect,
  organizeSheet,
  test,
  transactionDetails,
  transactionList,
  transactionRow,
  transactionsMenu,
} from '../../fixtures';
import {expectAccessible} from '../../utils/accessibility';
import {fulfillError, holdRequests} from '../../utils/api-mocks';
import {pastTheRetries} from '../../utils/clock';
import {animationsSettled, boxOf, placeSettled, scrollPlace} from '../../utils/layout';
import {filterChip} from '../../utils/transaction-filters';

test.use({serviceWorkers: 'block'});

const TAGS = `${API_URL}/tags`;
const LAST_DAY_OF_NEXT_YEAR = `${new Date().getFullYear() + 1}-12-31`;
const TRIP = [{name: 'Example trip', color: 'teal' as const}];

const someOfEach = (): TestBankDataRequest => ({
  accounts: [
    {
      name: 'Everyday account',
      iban: 'NL91ABNA0417164300',
      transactions: [
        {...paid('2024-02-03', '-20.00', 'Example Market', 'GROCERIES'), tags: TRIP},
        paid('2025-05-04', '-21.00', 'Example Market', 'GROCERIES'),
        paid('2026-10-05', '-22.00', 'Example Market', 'GROCERIES'),
        {...paid(LAST_DAY_OF_NEXT_YEAR, '-25.00', 'Example Market', 'GROCERIES'), tags: TRIP},
        {...paid('2026-10-06', '-23.00', 'Example Store', 'SHOPPING'), tags: TRIP},
        {
          ...paid('2026-10-07', '2400.00', 'Example Employer', 'INCOME'),
          tags: [{name: 'Edit', color: 'blue' as const}],
        },
        paid('2026-10-08', '-24.00', 'Example Unknown', 'NEEDS_REVIEW'),
      ],
    },
    {
      name: 'Old account',
      iban: 'DE89370400440532013000',
      hidden: true,
      transactions: [
        {...paid('2026-10-05', '-30.00', 'Example Corner Shop', 'GROCERIES'), tags: TRIP},
        paid('2026-10-06', '-31.00', 'Example Stall', 'NEEDS_REVIEW'),
      ],
    },
  ],
});

const manyTags = Array.from({length: 16}, (_, index) => ({
  name: `Trip (${String(index + 1).padStart(2, '0')})`,
  color: TAG_COLORS[index % TAG_COLORS.length],
}));

const oneOfEachTag = (): TestBankDataRequest => ({
  accounts: [
    {
      transactions: manyTags.map((tag, index) => ({
        ...paid('2026-10-05', '-22.00', `Example Shop ${index + 1}`, 'GROCERIES'),
        tags: [tag],
      })),
    },
  ],
});

test('Tags starts with New tag, and a tag opens Edit tag, whose link lists its transactions, a hidden account and a later date counted too', async ({
  page,
  bankData,
}) => {
  await bankData(someOfEach());
  await page.goto('/transactions');
  const sheet = organizeSheet(page);
  await sheet.openTags();
  await expect(sheet.firstRow).toHaveText('New tag');
  const tag = sheet.edit('Example trip');
  await expect(tag).toHaveAccessibleName('Edit Example trip with 4 transactions');
  await expect(tag.locator('[data-tag-label]')).toHaveText('Example trip');
  await expect(sheet.edit('Edit')).toHaveAccessibleName('Edit Edit with 1 transaction');
  await expectAccessible(page);

  await tag.click();
  await expect(sheet.step('Edit tag')).toBeVisible();
  await expect(sheet.transactions).toHaveText('See 4 transactions');
  await expectAccessible(page);
  await sheet.transactions.click();
  await expect(sheet.root).toHaveCount(0);
  await expect(filterChip(page, 'Example trip')).toBeVisible();
  await expect(transactionList(page).rows).toHaveCount(4);

  await page.goBack();
  await expect(sheet.step('Edit tag')).toBeVisible();
  await expect(sheet.transactions).toBeFocused();
});

async function scrolledToLowTag(page: Page) {
  const sheet = organizeSheet(page);
  await sheet.openTags();
  const tag = sheet.edit('Trip (15)');
  await expect(tag).toHaveAccessibleName('Edit Trip (15) with 1 transaction');
  await animationsSettled(sheet.root);
  await sheet.rows.first().hover();
  await page.mouse.wheel(0, 9000);
  await expect(sheet.rows.last()).toBeInViewport({ratio: 1});
  await placeSettled(tag);
  const {scrolled} = await scrollPlace(tag);
  expect(scrolled).toBeGreaterThan(0);
  const expectSamePlace = async () => {
    await expect(tag).toBeFocused();
    await expect.poll(async () => (await scrollPlace(tag)).scrolled).toBe(scrolled);
  };
  return {tag, expectSamePlace};
}

for (const viewport of [
  {width: 390, height: 844},
  {width: 1280, height: 720},
]) {
  test(`at ${viewport.width}px, Back in Edit tag returns to the tag's row at the same place`, async ({
    page,
    bankData,
  }) => {
    await bankData(oneOfEachTag());
    await page.setViewportSize(viewport);
    await page.goto('/transactions');
    const sheet = organizeSheet(page);
    const {tag, expectSamePlace} = await scrolledToLowTag(page);
    await tag.click();
    await expect(sheet.transactions).toHaveText('See 1 transaction');
    await sheet.back.click();
    await expectSamePlace();
  });

  test(`at ${viewport.width}px, Back from a tag's transactions returns to its row at the same place`, async ({
    page,
    bankData,
  }) => {
    await bankData(oneOfEachTag());
    await page.setViewportSize(viewport);
    await page.goto('/transactions');
    const sheet = organizeSheet(page);
    const {tag, expectSamePlace} = await scrolledToLowTag(page);
    await tag.click();
    await sheet.transactions.click();
    await expect(sheet.root).toHaveCount(0);
    await page.goBack();
    await expect(sheet.transactions).toBeFocused();
    await page.goBack();
    await expectSamePlace();
  });

  test(`at ${viewport.width}px, closing Tags after Back from a tag's transactions returns to the filters from before, and Forward opens it again`, async ({
    page,
    bankData,
  }) => {
    await bankData(someOfEach());
    await page.setViewportSize(viewport);
    await page.goto('/transactions?search=Example');
    const sheet = organizeSheet(page);
    await sheet.openTags();
    await sheet.edit('Example trip').click();
    await sheet.transactions.click();
    await expect(sheet.root).toHaveCount(0);
    await page.goBack();
    await expect(sheet.transactions).toBeFocused();
    await page.goBack();
    await expect(sheet.edit('Example trip')).toBeFocused();
    await sheet.close.click();
    await expect(sheet.root).toHaveCount(0);
    await expect(page).toHaveURL(/\/transactions\?search=Example$/);
    await expect(transactionList(page).more).toBeFocused();
    await page.goForward();
    await expect(sheet.step('Tags')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page).toHaveURL(/\/transactions\?search=Example$/);
  });
}

test('Back to a tag low in a window that got lower meanwhile brings its row into view', async ({
  page,
  bankData,
}) => {
  await bankData(oneOfEachTag());
  await page.setViewportSize({width: 1280, height: 900});
  await page.goto('/transactions');
  const sheet = organizeSheet(page);
  await sheet.openTags();
  const tag = sheet.edit('Trip (10)');
  await tag.click();
  await sheet.transactions.click();
  await expect(sheet.root).toHaveCount(0);
  await page.setViewportSize({width: 1280, height: 500});
  await page.goBack();
  await expect(sheet.transactions).toBeFocused();
  await page.goBack();
  await expect(tag).toBeFocused();
  await expect(tag).toBeInViewport({ratio: 1});
});

for (const {width, by, choose} of [
  {width: 390, by: 'a press', choose: (item: Locator) => item.click()},
  {width: 1280, by: 'a key', choose: (item: Locator) => item.press('Enter')},
])
  test(`at ${width}px, a sheet opened from the More menu by ${by} keeps the focus once the menu is gone`, async ({
    page,
    bankData,
  }) => {
    await bankData(someOfEach());
    await page.setViewportSize({width, height: 844});
    await page.emulateMedia({reducedMotion: 'no-preference'});
    await page.goto('/transactions');
    const sheet = organizeSheet(page);
    const menu = transactionsMenu(page);
    await menu.open();
    await choose(menu.tags);
    await expect(sheet.step('Tags')).toBeVisible();
    await expect(page.locator('[data-layer]')).toHaveCount(1);
    await animationsSettled(sheet.root);
    await page.keyboard.press('Tab');
    await expect(sheet.root.locator(':focus')).toHaveCount(1);
    await sheet.close.click();
    await expect(sheet.root).toHaveCount(0);
    await expect(transactionList(page).more).toBeFocused();
  });

test('the count of a tag follows a transaction that gets it', async ({page, bankData}) => {
  await bankData(someOfEach());
  await page.goto('/transactions');
  const sheet = organizeSheet(page);
  await sheet.openTags();
  await expect(sheet.edit('Example trip')).toHaveAccessibleName(
    'Edit Example trip with 4 transactions',
  );
  await sheet.close.click();
  await expect(sheet.root).toHaveCount(0);

  await transactionRow(page, 'Example Employer').open.click();
  const details = transactionDetails(page);
  await details.tags.click();
  await details.option('Example trip').click();
  await details.button('Save tags').click();
  await expect(details.heading('Transaction')).toBeVisible();
  await details.close.click();
  await sheet.openTags();
  await expect(sheet.edit('Example trip')).toHaveAccessibleName(
    'Edit Example trip with 5 transactions',
  );
});

test('offline, the tags stay and a change says why it is off', async ({page, bankData}) => {
  await bankData(someOfEach());
  await page.goto('/transactions');
  const sheet = organizeSheet(page);
  await sheet.openTags();
  await expect(sheet.edit('Example trip')).toBeVisible();
  await page.context().setOffline(true);
  await expect(sheet.edit('Example trip')).toBeVisible();
  await sheet.edit('Example trip').click();
  await expect(sheet.step('Edit tag')).toBeVisible();
  await expect(sheet.commit).toBeDisabled();
  await expect(sheet.commit).toHaveAccessibleName(/^Offline\s· Connect to save$/);
});

test('the only tag offers no merge', async ({page, bankData}) => {
  const payment = paid('2026-09-20', '-12.00', 'Example Bakery', 'EATING_OUT');
  await bankData({accounts: [{transactions: [{...payment, tags: TRIP}]}]});
  await page.goto('/transactions');
  const sheet = organizeSheet(page);
  await sheet.openTags();
  await sheet.edit('Example trip').click();
  await expect(sheet.remove).toBeVisible();
  await expect(sheet.merge).toHaveCount(0);
});

test('no tags yet says how to make one, and while the list loads it holds the rows it last had', async ({
  page,
  bankData,
}) => {
  await bankData({
    accounts: [{transactions: [paid('2026-10-10', '-9.00', 'Example Bar', 'EATING_OUT')]}],
  });
  await page.goto('/transactions');
  const sheet = organizeSheet(page);
  await sheet.openTags();
  await expect(sheet.root).toContainText('No tags yet. Create one here or from a transaction.');
  await expect(sheet.firstRow).toHaveText('New tag');
  for (const name of ['Example one', 'Example two', 'Example three'])
    await page.request.post(TAGS, {
      data: {name, color: 'blue'} satisfies TagSaveRequest,
      headers: APP_ORIGIN_HEADERS,
    });
  await page.reload();
  await expect(sheet.edit('Example three')).toBeVisible();
  const endOf = async (locator: Locator) => {
    const {x, width} = await boxOf(locator);
    return x + width;
  };
  const count = sheet.edit('Example three').locator('[data-value]');
  const loaded = {count: await endOf(count), row: await boxOf(sheet.rows.first())};
  await expect.poll(() => page.evaluate(() => localStorage.length)).toBeGreaterThan(0);
  const release = await holdRequests(page, TAGS, {
    method: 'GET',
    then: (route) => fulfillError(route, 500),
  });
  try {
    await page.clock.install({time: Date.now() + 25 * 60 * 60 * 1000});
    await page.reload();
    await expect(sheet.root.getByRole('status').filter({hasText: 'Loading tags'})).toHaveCount(1);
    await expect(sheet.root.locator('[data-bone-row]')).toHaveCount(3);
    const bones = sheet.root.locator('[data-bone-row]').first();
    const {x, y, height} = loaded.row;
    expect(await boxOf(bones)).toMatchObject({x, y, height});
    expect(await endOf(bones.locator('[data-value]'))).toBeCloseTo(loaded.count, 0);
  } finally {
    release();
  }
  await pastTheRetries(page, sheet.root.getByText("Couldn't load your tags"));
});
