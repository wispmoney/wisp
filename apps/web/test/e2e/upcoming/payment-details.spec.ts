import type {Locator, Page, Request} from '@playwright/test';
import {
  TAG_NAME_MAX_LENGTH,
  type TagSaveRequest,
  type TestBankDataRequest,
  type TestBankDataResponse,
  type TestBankTransactionInput,
} from '@wisp/contracts';

import {TODAY, history} from '../../data/test-bank-data.data';
import {API_URL, APP_ORIGIN_HEADERS, expect, paymentDetails, test} from '../../fixtures';
import {expectAccessible} from '../../utils/accessibility';
import {errorReply, holdRequests} from '../../utils/api-mocks';
import {
  animationsSettled,
  boxOf,
  expectNoHorizontalOverflow,
  expectOnPaper,
  expectTheme,
  layoutShifts,
  storeTheme,
} from '../../utils/layout';
import {paymentPath} from '../../utils/payment-details';

test.use({timezoneId: 'Europe/Amsterdam', serviceWorkers: 'block'});

type BankData = (data: TestBankDataRequest) => Promise<TestBankDataResponse>;

const RAILWAYS: TestBankTransactionInput = {
  amount: '-60.50',
  bookingDate: '2026-10-11',
  description: 'Example Railways',
};
const SAVE_TAGS = '**/bank-transactions/*/tags';
const LONG_TAG = 'A rather long tag name for work';

async function openPayment(page: Page, bankData: BankData, transaction = RAILWAYS) {
  const {bankAccounts} = await bankData({accounts: [{transactions: [transaction]}]});
  const [id] = bankAccounts[0].transactionIds;
  await page.clock.setFixedTime(TODAY);
  await page.goto(await paymentPath(page, bankData, id, TODAY));
  return paymentDetails(page);
}

async function createTags(page: Page, names: string[]) {
  for (const name of names) {
    const created = await page.request.post(`${API_URL}/tags`, {
      data: {name} satisfies TagSaveRequest,
      headers: APP_ORIGIN_HEADERS,
    });
    expect(created.status()).toBe(201);
  }
}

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

const watchPlace = (layer: Locator) =>
  layer.evaluateHandle((element) => {
    const places = new Set<string>();
    const look = () => {
      if (!element.isConnected) return;
      const {x, y} = element.getBoundingClientRect();
      places.add(`${Math.round(x)}, ${Math.round(y)}`);
      requestAnimationFrame(look);
    };
    look();
    return places;
  });

const optionFits = (option: Locator) =>
  option.evaluate((element) => {
    const {right} = element.getBoundingClientRect();
    const isInside = (part: HTMLElement) =>
      part.scrollWidth <= part.clientWidth && part.getBoundingClientRect().right <= right;
    return right <= 320 && [...element.querySelectorAll<HTMLElement>('span')].every(isInside);
  });

for (const viewport of [
  {width: 1440, height: 900},
  {width: 393, height: 852},
]) {
  test(`while a payment loads at ${viewport.width}px, its placeholders sit where its header, fields and switches land`, async ({
    page,
    bankData,
  }) => {
    const {bankAccounts} = await bankData({accounts: [{transactions: [RAILWAYS]}]});
    const [id] = bankAccounts[0].transactionIds;
    const path = await paymentPath(page, bankData, id, TODAY);
    await page.clock.setFixedTime(TODAY);
    await page.setViewportSize(viewport);
    const release = await holdRequests(page, `**/bank-transactions/${id}`);
    const details = paymentDetails(page);
    const loading = details.root.getByRole('status', {name: 'Loading bank transaction'});
    const parts = () =>
      details.root.evaluate((root) => {
        const top = root.getBoundingClientRect().top;
        const properties = root.querySelector('header ~ div dl')!.parentElement!;
        return [
          ...root.querySelectorAll('header > *'),
          ...properties.querySelectorAll(
            ':scope dl > div, :scope > div, :scope > p, :scope > section',
          ),
        ].map((element) => {
          const {y, height} = element.getBoundingClientRect();
          return {y: y - top, height};
        });
      });
    let before;
    try {
      await page.goto(path);
      await expect(loading).toBeVisible();
      await page.evaluate(() => document.fonts.ready);
      await animationsSettled(details.root);
      before = await parts();
    } finally {
      release();
    }
    await expect(details.amount).not.toBeEmpty();
    await expect(loading).toHaveCount(0);
    const after = await parts();
    expect(after).toHaveLength(before.length);
    after.forEach((part, index) => {
      expect(Math.abs(part.y - before[index].y)).toBeLessThanOrEqual(1);
      expect(Math.abs(part.height - before[index].height)).toBeLessThanOrEqual(1);
    });
  });
}

for (const {state, transaction, category, status} of [
  {
    state: 'whose re-check failed keeps its category and says so',
    transaction: {category: 'GROCERIES', categoryStatus: 'FAILED', categorySource: 'AI'},
    category: 'Groceries',
    status: 'Categorization failed. Choose a category.',
  },
  {
    state: 'skipped with AI categorization off shows its source',
    transaction: {category: 'GROCERIES', categoryStatus: 'SKIPPED', categorySource: 'AI'},
    category: 'Groceries',
    status: 'Suggested by AI',
  },
  {
    state: 'skipped without a category is uncategorized',
    transaction: {category: null, categoryStatus: 'SKIPPED', categorySource: null},
    category: 'Choose a category',
    status: 'Uncategorized',
  },
  {
    state: 'past the AI allowance says until when it waits',
    transaction: {
      category: null,
      categoryStatus: 'PENDING',
      categorySource: null,
      categoryWaitingUntil: '2026-12-03',
    },
    category: 'Uncategorized',
    status: 'Waiting until 3 Dec',
  },
] as const) {
  test(`a payment ${state}`, async ({page, bankData}) => {
    await page.setViewportSize({width: 1440, height: 900});
    const details = await openPayment(page, bankData, {...history()[2], ...transaction});
    await expect(details.category).toHaveText(category);
    await expect(details.categoryStatus).toHaveText(status);
  });
}

test('a long category status sits under its field, wide enough to read', async ({
  page,
  bankData,
}) => {
  await page.setViewportSize({width: 1440, height: 900});
  const details = await openPayment(page, bankData, {
    ...history()[2],
    category: 'GROCERIES',
    categoryStatus: 'FAILED',
  });
  await expect(details.categoryStatus).toHaveText('Categorization failed. Choose a category.');
  await animationsSettled(details.root);
  const [status, field] = await Promise.all([
    boxOf(details.categoryStatus),
    boxOf(details.category),
  ]);
  expect(status.y).toBeGreaterThanOrEqual(field.y + field.height);
  expect(status.width).toBeGreaterThan(100);
});

test('a note typed in a payment on a phone saves on leaving the field without moving its label', async ({
  page,
  bankData,
}) => {
  await page.setViewportSize({width: 390, height: 844});
  const {root, note} = await openPayment(page, bankData);
  const noteRow = note.locator('xpath=ancestor::div[contains(@class, "border-b")][1]');
  const rowHeight = () => noteRow.evaluate((row) => row.getBoundingClientRect().height);
  await animationsSettled(root);
  await note.fill('Two nights');
  const typedHeight = await rowHeight();
  const label = root.getByText('Note', {exact: true});
  const before = await label.boundingBox();
  await note.blur();
  await expect(noteRow.getByRole('status')).toHaveText('Saved');
  expect(layoutShifts(before, await label.boundingBox())).toEqual([]);
  expect(layoutShifts(typedHeight, await rowHeight())).toEqual([]);
  await expectAccessible(page);
});

test("on a desktop, a payment's tag picker keeps its size and place while the tags load, more are chosen and it closes, and saves them together, on Try again after a refusal", async ({
  page,
  bankData,
}) => {
  await page.setViewportSize({width: 1440, height: 900});
  await createTags(page, ['Example holiday with friends', 'Example work']);
  const {addTag, tags} = await openPayment(page, bankData, {
    ...RAILWAYS,
    tags: [{name: 'Example trip', color: 'blue'}],
  });
  const picker = page.getByRole('dialog', {name: 'Tags'});
  const option = (name: string) => picker.getByRole('option', {name, exact: true});
  const save = picker.getByRole('button', {name: 'Save tags'});
  const release = await holdRequests(page, /\/tags$/);
  let loading;
  try {
    await addTag.click();
    await expect(picker.getByText('Loading your tags')).toBeAttached();
    await animationsSettled(picker);
    loading = await boxOf(picker);
  } finally {
    release();
  }
  await expect(option('Example trip')).toHaveAttribute('aria-selected', 'true');
  await expect(option('Example trip').locator('[data-tag-label]')).toBeVisible();
  await expect(save).toBeDisabled();
  for (const name of ['Example holiday with friends', 'Example work']) {
    await option(name).click();
    await expect(option(name)).toHaveAttribute('aria-selected', 'true');
    expect(layoutShifts(loading, await boxOf(picker)), name).toEqual([]);
  }
  await errorReply(page, SAVE_TAGS, {times: 2});
  const retry = picker.getByRole('button', {name: "Couldn't save · Try again"});
  await save.click();
  await expect(picker.getByRole('alert')).toHaveText("Couldn't save the tags.");
  await option('Example work').click();
  await expect(save).toBeEnabled();
  await expect(picker.getByRole('alert')).toHaveCount(0);
  await option('Example work').click();
  await save.click();
  const places = await watchPlace(picker.locator('xpath=..'));
  await retry.click();
  await expect(picker).toBeHidden();
  expect(await places.evaluate((seen) => [...seen])).toHaveLength(1);
  await expect(addTag).toBeFocused();
  await expect(tags.getByRole('button', {name: /^Remove tag/})).toHaveCount(3);
  await tags.getByRole('button', {name: 'Remove tag Example trip'}).click();
  await expect(tags.getByRole('button', {name: /^Remove tag/})).toHaveCount(2);
});

test('a tag chosen while the removal of another is being saved is saved without the removed one', async ({
  page,
  bankData,
}) => {
  await page.setViewportSize({width: 1440, height: 900});
  await createTags(page, ['Example work']);
  const {addTag, tags} = await openPayment(page, bankData, {
    ...RAILWAYS,
    tags: [{name: 'Example trip', color: 'blue'}],
  });
  const picker = page.getByRole('dialog', {name: 'Tags'});
  const option = (name: string) => picker.getByRole('option', {name, exact: true});
  const release = await holdRequests(page, SAVE_TAGS, {times: 1});
  try {
    await tags.getByRole('button', {name: 'Remove tag Example trip'}).click();
    await expect.poll(() => release.held.length).toBe(1);
    await addTag.click();
    await expect(option('Example trip')).toHaveAttribute('aria-selected', 'false');
    await option('Example work').click();
  } finally {
    release();
  }
  await picker.getByRole('button', {name: 'Save tags'}).click();
  await expect(picker).toBeHidden();
  await expect(tags.getByRole('button', {name: /^Remove tag/})).toHaveAccessibleName(
    'Remove tag Example work',
  );
});

test("a payment's tag search stops at the longest name a tag can have, and is empty when the picker opens again", async ({
  page,
  bankData,
}) => {
  await page.setViewportSize({width: 700, height: 900});
  const {addTag} = await openPayment(page, bankData);
  const picker = page.getByRole('dialog', {name: 'Tags'});
  const search = picker.getByRole('combobox', {name: 'Find or add a tag'});
  await addTag.click();
  await search.pressSequentially('W'.repeat(TAG_NAME_MAX_LENGTH + 1));
  const longest = 'W'.repeat(TAG_NAME_MAX_LENGTH);
  await expect(search).toHaveValue(longest);
  await expect(picker.getByRole('button', {name: `Add "${longest}"`})).toBeVisible();
  await picker.getByRole('button', {name: 'Close'}).click();
  await expect(picker).toBeHidden();
  await addTag.click();
  await expect(search).toHaveValue('');
});

for (const colorScheme of ['light', 'dark'] as const) {
  test.describe(`a payment's tag picker on a 320 px phone in ${colorScheme}`, () => {
    const openTagPicker = async (page: Page, bankData: BankData) => {
      const longest = 'W'.repeat(TAG_NAME_MAX_LENGTH);
      await createTags(page, [longest, 'Example trip']);
      await storeTheme(page, colorScheme);
      await page.setViewportSize({width: 320, height: 640});
      const details = await openPayment(page, bankData);
      await expectTheme(page, colorScheme);
      await details.addTag.click();
      const picker = page.getByRole('dialog', {name: 'Tags'});
      await expect(picker.getByRole('heading', {name: 'Tags'})).toBeVisible();
      return {longest, details, picker};
    };

    test('fits the longest tag and a new one without sideways scroll', async ({page, bankData}) => {
      const {longest, picker} = await openTagPicker(page, bankData);
      await animationsSettled(picker);
      await expectOnPaper(picker);
      const search = picker.getByRole('combobox', {name: 'Find or add a tag'});
      await expect(search).not.toBeFocused();
      const longestOption = picker.getByRole('option', {name: longest, exact: true});
      await expect(longestOption).toBeVisible();
      expect(await optionFits(longestOption)).toBe(true);

      await search.fill(LONG_TAG);
      await picker.getByRole('button', {name: `Add "${LONG_TAG}"`}).click();
      const newTag = picker.getByRole('option', {name: LONG_TAG, exact: true});
      await expect(newTag).toBeVisible();
      expect(await optionFits(newTag)).toBe(true);
      await expectNoHorizontalOverflow(page);
      await expectAccessible(page);
    });

    test('saves the chosen tags together and lines the tags up with the other values', async ({
      page,
      bankData,
    }) => {
      const {longest, details, picker} = await openTagPicker(page, bankData);
      const saves = recordTagSaves(page);
      const search = picker.getByRole('combobox', {name: 'Find or add a tag'});
      await search.fill(LONG_TAG);
      await picker.getByRole('button', {name: `Add "${LONG_TAG}"`}).click();
      await expect(
        picker.getByRole('option', {name: LONG_TAG, exact: true, selected: true}),
      ).toBeVisible();
      await search.fill('');
      await picker.getByRole('option', {name: longest, exact: true}).click();
      await picker.getByRole('option', {name: 'Example trip', exact: true}).click();
      expect(saves).toEqual([]);
      await picker.getByRole('button', {name: 'Save tags'}).click();
      await expect(picker).toBeHidden();
      await expect(details.addTag).toBeFocused();
      const {tags} = details;
      await expect(tags.getByRole('button', {name: /^Remove tag/})).toHaveCount(3);
      await expect.poll(() => saves).toEqual(['sent', 'finished']);
      for (const name of [LONG_TAG, longest, 'Example trip'])
        await expect(tags.getByRole('button', {name: `Remove tag ${name}`})).toBeVisible();
      await expectNoHorizontalOverflow(page);
      const box = await boxOf(tags);
      expect(box.x + box.width).toBeLessThanOrEqual(320);
      const value = await boxOf(details.property('Paid from').getByRole('definition'));
      const dot = await boxOf(tags.locator('li').first().locator('[aria-hidden]').first());
      expect(Math.abs(dot.x - value.x), "a tag's dot lines up with the values").toBeLessThan(1);
    });

    test('takes the focus and keeps Tab inside, closes on Escape and leaves the payment open', async ({
      page,
      bankData,
    }) => {
      const {details, picker} = await openTagPicker(page, bankData);
      await animationsSettled(picker);
      await expect(picker.getByRole('heading', {name: 'Tags'})).toBeFocused();
      for (const name of ['Close', 'Tags', 'Find or add a tag']) {
        await page.keyboard.press('Tab');
        await expect(picker.locator(':focus')).toHaveAccessibleName(name);
      }
      await page.keyboard.press('Escape');
      await expect(picker).toBeHidden();
      await expect(details.root).toBeVisible();
    });
  });
}
