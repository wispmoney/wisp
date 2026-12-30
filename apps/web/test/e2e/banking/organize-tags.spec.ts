import type {Page} from '@playwright/test';
import {
  type BankTransactionTagsUpdate,
  type Tag,
  type TagSaveRequest,
  type TagUpdateRequest,
  type TagWithCount,
  type TestBankDataRequest,
  type TestTagInput,
} from '@wisp/contracts';

import {paid} from '../../data/home-bank-data.data';
import {
  API_URL,
  APP_ORIGIN_HEADERS,
  expect,
  organizeSheet,
  test,
  transactionList,
  transactionRow,
} from '../../fixtures';
import {sidebar} from '../../parts/sidebar';
import {expectAccessible} from '../../utils/accessibility';
import {
  errorReply,
  fulfillError,
  holdRequests,
  loseReplies,
  rateLimited,
} from '../../utils/api-mocks';
import {nextFrames} from '../../utils/bank-refresh';
import {pastTheRetries} from '../../utils/clock';
import {animationsSettled} from '../../utils/layout';
import {recordQueries} from '../../utils/requests';
import {refocus} from '../../utils/saved-data';
import {slowStepsBack} from '../../utils/slow-history';
import {watchSteps} from '../../utils/steps';
import {countAfterToasts, shownAndWaitingToasts, toasts} from '../../utils/toasts';
import {filterChip} from '../../utils/transaction-filters';

test.use({serviceWorkers: 'block'});
const PHONE = {width: 390, height: 844};
const TAGS = `${API_URL}/tags`;
const ONE_TAG = `${API_URL}/tags/*`;
const MERGE = `${API_URL}/tags/*/merge`;
const BOTH = `${API_URL}/bank-transactions/totals?**`;
const MAY_NOT_BE_SAVED = "Can't reach Wisp, so the change may not be saved.";
const BOTH_FAILED = "Couldn't count the transactions with both tags. You can still merge them.";
const UNCONFIRMED = "Couldn't confirm it. Check it before you try again.";
const ROME: TestTagInput = {name: 'Rome trip', color: 'blue'};
const ITALY: TestTagInput = {name: 'Italy', color: 'orange'};
const LISBON: TestTagInput = {name: 'Lisbon', color: 'teal'};

const travels = (): TestBankDataRequest => ({
  accounts: [
    {
      transactions: [
        {...paid('2026-09-20', '-12.00', 'Example Bakery', 'EATING_OUT'), tags: [ITALY]},
        {...paid('2026-10-10', '-240.00', 'Example Hotel', 'TRAVEL'), tags: [ROME, ITALY]},
        {...paid('2026-10-11', '-60.50', 'Example Railways', 'TRAVEL'), tags: [ROME]},
        {...paid('2026-10-12', '-18.00', 'Example Museum', 'ENTERTAINMENT'), tags: [LISBON]},
      ],
    },
  ],
});

const savedTags = async (page: Page) =>
  (await (await page.request.get(TAGS)).json()) as TagWithCount[];
const tagNamed = async (page: Page, name: string) =>
  (await savedTags(page)).find((tag) => tag.name === name)!;
const filteredBy = (...tags: Tag[]) =>
  `/transactions?tagIds=${encodeURIComponent(JSON.stringify(tags.map(({id}) => id)))}`;

async function addTags(page: Page, names: string[]) {
  for (const name of names)
    await page.request.post(TAGS, {
      data: {name, color: 'blue'} satisfies TagSaveRequest,
      headers: APP_ORIGIN_HEADERS,
    });
}

const changeElsewhere = async (page: Page, {id}: Tag, change: TagUpdateRequest) =>
  expect(
    (await page.request.patch(`${TAGS}/${id}`, {data: change, headers: APP_ORIGIN_HEADERS})).ok(),
  ).toBe(true);
const deleteElsewhere = async (page: Page, {id}: Tag) =>
  expect((await page.request.delete(`${TAGS}/${id}`, {headers: APP_ORIGIN_HEADERS})).ok()).toBe(
    true,
  );

async function openTags(page: Page) {
  const sheet = organizeSheet(page);
  await sheet.openTags();
  return sheet;
}

async function openEdit(page: Page, name: string) {
  const sheet = await openTags(page);
  await sheet.edit(name).click();
  await expect(sheet.step('Edit tag')).toBeVisible();
  return sheet;
}

async function openDelete(page: Page, name: string) {
  const sheet = await openEdit(page, name);
  await sheet.remove.click();
  await expect(sheet.step('Delete tag')).toBeVisible();
  return sheet;
}

async function openMerge(page: Page, from: string, into: string) {
  const sheet = await openEdit(page, from);
  await sheet.merge.click();
  await sheet.target(into).click();
  await expect(sheet.step('Merge tags')).toBeVisible();
  return sheet;
}

async function openMergeByAddress(page: Page, from: string, into: string) {
  const [tag, target] = [await tagNamed(page, from), await tagNamed(page, into)];
  await page.goto(`/transactions?organize=merge-tag&tag=${tag.id}&into=${target.id}`);
  return organizeSheet(page);
}

test('a new tag opens ready to type with the next unused colour, says at the field what is wrong with its name, and stands in the list once saved', async ({
  page,
  bankData,
}) => {
  await bankData(travels());
  await page.goto('/transactions');
  const sheet = await openTags(page);
  await sheet.newTag.click();
  await expect(sheet.name).toBeFocused();
  await expect(sheet.color('Pink')).toBeChecked();
  await sheet.commit.click();
  await expect(sheet.name).toHaveAccessibleDescription('Enter a name.');
  await sheet.name.fill('italy');
  await sheet.commit.click();
  await expect(sheet.name).toHaveAccessibleDescription('You already have a tag with this name.');
  await expectAccessible(page);

  await sheet.name.fill('Example trip');
  await sheet.color('Pink').focus();
  await page.keyboard.press('ArrowRight');
  await expect(sheet.color('Green')).toBeFocused();
  await expect(sheet.color('Green')).toBeChecked();
  await sheet.commit.click();
  await expect(sheet.step('Tags')).toBeVisible();
  await expect(sheet.newTag).toBeFocused();
  await expect(sheet.edit('Example trip')).toHaveAccessibleName(
    'Edit Example trip with 0 transactions',
  );
  expect((await tagNamed(page, 'Example trip')).color).toBe('green');
  await expectAccessible(page);
});

test('Edit tag keeps a rename and a colour when saving fails, says why once, saves them on Try again, and sends nothing when nothing changed', async ({
  page,
  bankData,
}) => {
  await bankData(travels());
  await page.goto('/transactions');
  const sheet = await openEdit(page, 'Rome trip');
  await expect(sheet.color('Blue')).toBeChecked();
  await expectAccessible(page);
  await sheet.name.fill('Rome 2026');
  await sheet.color('Teal').click();
  await errorReply(page, ONE_TAG, {method: 'PATCH'});
  await sheet.commit.click();
  await expect(sheet.failure).toHaveText("Couldn't save the tag. Try again.");
  expect(await countAfterToasts(page, toasts(page))).toBe(0);
  await expect(sheet.name).toHaveValue('Rome 2026');
  await expect(sheet.color('Teal')).toBeChecked();
  await page.unroute(ONE_TAG);
  await expect(sheet.commit).toHaveAccessibleName('Try again');
  await expect(sheet.commit).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(sheet.edit('Rome 2026')).toBeFocused();
  expect((await tagNamed(page, 'Rome 2026')).color).toBe('teal');

  const saves = recordQueries(page, /\/tags\/[^/]+$/);
  await sheet.edit('Rome 2026').click();
  await sheet.commit.click();
  await expect(sheet.edit('Rome 2026')).toBeFocused();
  expect(saves.all).toHaveLength(0);
});

test('a tag being saved after its form was closed waits, then shows the saved values, and the filter and its rows take the new name', async ({
  page,
  bankData,
}) => {
  await bankData(travels());
  await page.goto(filteredBy(await tagNamed(page, 'Rome trip')));
  const sheet = await openEdit(page, 'Rome trip');
  await sheet.name.fill('Rome 2026');
  await sheet.color('Teal').click();
  const release = await holdRequests(page, ONE_TAG, {method: 'PATCH'});
  try {
    await sheet.commit.click();
    await expect(sheet.commit).toHaveAccessibleName('Saving…');
    await sheet.close.click();
    await expect(sheet.root).toHaveCount(0);
    await openTags(page);
    await sheet.root.getByRole('button', {name: /^Edit Rome/}).click();
    await expect(sheet.commit).toHaveAccessibleName('Saving…');
    await expect(sheet.name).not.toBeEditable();
  } finally {
    release();
  }
  await expect(sheet.name).toBeEditable();
  await expect(sheet.name).toHaveValue('Rome 2026');
  await expect(sheet.color('Teal')).toBeChecked();
  await sheet.close.click();
  await expect(filterChip(page, 'Rome 2026')).toBeVisible();
  await expect(transactionRow(page, 'Example Hotel').open).toHaveAccessibleName(
    /tagged .*Rome 2026/,
  );
});

test('an open form takes what another device changed, keeps what was typed here, and saves only that', async ({
  page,
  bankData,
}) => {
  await bankData(travels());
  await page.goto('/transactions');
  const rome = await tagNamed(page, 'Rome trip');
  const sheet = await openEdit(page, 'Rome trip');
  await changeElsewhere(page, rome, {name: 'Rome 2026', color: 'pink'});
  await refocus(page);
  await expect(sheet.name).toHaveValue('Rome 2026');
  await expect(sheet.color('Pink')).toBeChecked();
  await sheet.name.fill('Rome in May');
  await changeElsewhere(page, rome, {name: 'Rome 2027', color: 'green'});
  await refocus(page);
  await expect(sheet.color('Green')).toBeChecked();
  await expect(sheet.name).toHaveValue('Rome in May');
  await changeElsewhere(page, rome, {color: 'violet'});
  await sheet.commit.click();
  await expect(sheet.edit('Rome in May')).toBeVisible();
  expect(await tagNamed(page, 'Rome in May')).toMatchObject({id: rome.id, color: 'violet'});
});

for (const {step, open} of [
  {
    step: 'Edit tag',
    open: async (page: Page) => {
      const sheet = await openEdit(page, 'Rome trip');
      await sheet.name.fill('Rome 2026');
      return sheet;
    },
  },
  {step: 'Merge tags', open: (page: Page) => openMerge(page, 'Rome trip', 'Italy')},
  {step: 'Delete tag', open: (page: Page) => openDelete(page, 'Rome trip')},
])
  test(`${step} on a tag that another device deleted goes back to the tags and says it can’t be found`, async ({
    page,
    bankData,
  }) => {
    await bankData(travels());
    await page.goto('/transactions');
    const rome = await tagNamed(page, 'Rome trip');
    const sheet = await open(page);
    await expect(sheet.step(step)).toBeVisible();
    await expect(sheet.commit).toBeEnabled();
    await deleteElsewhere(page, rome);
    await sheet.commit.click();
    await expect(sheet.step('Tags')).toContainText("Couldn't find this tag.");
    await expect(sheet.edit('Rome trip')).toHaveCount(0);
    expect(await countAfterToasts(page, toasts(page))).toBe(0);
  });

test('Merge tags follows both tags, and goes back to Merge into when the other one is deleted meanwhile', async ({
  page,
  bankData,
}) => {
  await bankData(travels());
  await page.goto('/transactions');
  const [rome, italy] = [await tagNamed(page, 'Rome trip'), await tagNamed(page, 'Italy')];
  const sheet = await openMerge(page, 'Rome trip', 'Italy');
  await changeElsewhere(page, rome, {name: 'Rome 2026'});
  await refocus(page);
  await expect(sheet.root).toContainText('Rome 20262 transactions');
  await deleteElsewhere(page, italy);
  await refocus(page);
  await expect(sheet.step('Merge into')).toContainText("Couldn't find this tag.");
  await expect(sheet.root.getByRole('option')).toHaveText(['Lisbon']);
});

test('Merge tags opened for a tag that is gone offers the other tags to merge into', async ({
  page,
  bankData,
}) => {
  await bankData(travels());
  const [rome, italy] = [await tagNamed(page, 'Rome trip'), await tagNamed(page, 'Italy')];
  await deleteElsewhere(page, italy);
  await page.goto(`/transactions?organize=merge-tag&tag=${rome.id}&into=${italy.id}`);
  const sheet = organizeSheet(page);
  await expect(sheet.step('Merge into')).toContainText("Couldn't find this tag.");
  await expect(sheet.root.getByRole('option')).toHaveText(['Lisbon']);
});

test('Merge tags says how many transactions have both tags only when they were counted after each tag', async ({
  page,
  bankData,
}) => {
  const {bankAccounts} = await bankData(travels());
  await page.goto('/transactions');
  const rome = await tagNamed(page, 'Rome trip');
  const sheet = await openMerge(page, 'Rome trip', 'Italy');
  await expect(sheet.merged).toContainText('3 transactions');
  const museum = `${API_URL}/bank-transactions/${bankAccounts[0].transactionIds[3]}/tags`;
  const tagged = await page.request.put(museum, {
    data: {tagIds: [rome.id]} satisfies BankTransactionTagsUpdate,
    headers: APP_ORIGIN_HEADERS,
  });
  expect(tagged.ok()).toBe(true);
  await errorReply(page, BOTH);
  await page.clock.install();
  await refocus(page);
  await pastTheRetries(page, sheet.failure);
  await expect(sheet.failure).toContainText(BOTH_FAILED);
  await expect(sheet.merged).toContainText('Not counted');
  await page.unroute(BOTH);
  await sheet.root.getByRole('button', {name: 'Try again'}).click();
  await expect(sheet.merged).toContainText('4 transactions');
  await expect(sheet.root).toContainText('1 transaction has both tags.');
});

for (const {step, open, says} of [
  {
    step: 'Merge tags',
    open: async (page: Page) => {
      const sheet = await openEdit(page, 'Rome trip');
      await sheet.merge.click();
      await expect(sheet.target('Italy')).toBeVisible();
      return {sheet, last: sheet.target('Italy')};
    },
    says: '4 transactions',
  },
  {
    step: 'Delete tag',
    open: async (page: Page) => {
      const sheet = await openEdit(page, 'Rome trip');
      return {sheet, last: sheet.remove};
    },
    says: 'will be removed from 3 transactions',
  },
])
  test(`${step} waits until the tags are counted again, and a failed count is tried again there`, async ({
    page,
    bankData,
  }) => {
    const {bankAccounts} = await bankData(travels());
    await page.goto('/transactions');
    const rome = await tagNamed(page, 'Rome trip');
    const {sheet, last} = await open(page);
    const museum = `${API_URL}/bank-transactions/${bankAccounts[0].transactionIds[3]}/tags`;
    const tagged = await page.request.put(museum, {
      data: {tagIds: [rome.id]} satisfies BankTransactionTagsUpdate,
      headers: APP_ORIGIN_HEADERS,
    });
    expect(tagged.ok()).toBe(true);
    const release = await holdRequests(page, TAGS, {
      method: 'GET',
      then: (route) => fulfillError(route, 429),
    });
    try {
      await last.click();
      await expect(sheet.step(step)).toBeVisible();
      await expect(sheet.commit).toBeDisabled();
    } finally {
      release();
    }
    await expect(sheet.failure).toContainText("Couldn't load your tags");
    await expect(sheet.commit).toBeDisabled();
    await page.unroute(TAGS);
    await sheet.root.getByRole('button', {name: 'Try again'}).click();
    await expect(sheet.root).toContainText(says);
    await expect(sheet.commit).toBeEnabled();
  });

test('Merge tags keeps its numbers while it saves', async ({page, bankData}) => {
  await bankData(travels());
  await page.goto('/transactions');
  const sheet = await openMerge(page, 'Rome trip', 'Italy');
  await expect(sheet.merged).toContainText('3 transactions');
  const release = await holdRequests(page, BOTH);
  try {
    const readAgain = page.waitForResponse(TAGS);
    await sheet.commit.click();
    await readAgain;
    await expect(sheet.commit).toHaveAccessibleName('Merging…');
    await expect(sheet.root).toContainText('1 transaction has both tags.');
    await expect(sheet.root.getByRole('definition').nth(1)).toHaveText('2 transactions');
  } finally {
    release();
  }
  await expect(sheet.step('Tags')).toContainText('Merged Rome trip into Italy');
});

test('a filter on a merged tag takes the kept tag, also when the tags can only be read again later', async ({
  page,
  bankData,
}) => {
  await bankData(travels());
  await page.goto(filteredBy(await tagNamed(page, 'Italy')));
  const sheet = await openMerge(page, 'Italy', 'Lisbon');
  await rateLimited(page, TAGS, {method: 'GET'});
  await sheet.commit.click();
  await expect(sheet.step('Tags')).toContainText('Merged Italy into Lisbon');
  await page.unroute(TAGS);
  await refocus(page);
  await expect(sheet.edit('Italy')).toHaveCount(0);
  await sheet.close.click();
  await expect(transactionList(page).chips).toHaveText([/Lisbon/]);
  await expect(transactionList(page).rows).toHaveCount(3);
});

test('a refused merge leaves no trace: the tag deleted afterwards takes its filter away', async ({
  page,
  bankData,
}) => {
  await bankData(travels());
  await page.goto(filteredBy(await tagNamed(page, 'Rome trip')));
  const sheet = await openMerge(page, 'Rome trip', 'Italy');
  await errorReply(page, MERGE, {status: 400});
  await sheet.commit.click();
  await expect(sheet.failure).toHaveText("Couldn't merge the tags. Try again.");
  await sheet.back.click();
  await sheet.back.click();
  await sheet.remove.click();
  await sheet.commit.click();
  await expect(sheet.step('Tags')).toContainText('Deleted Rome trip');
  await sheet.close.click();
  await expect(page).toHaveURL(/\/transactions$/);
  await expect(transactionList(page).rows).toHaveCount(4);
});

for (const {how, open, chips, rows} of [
  {
    how: 'merged',
    open: (page: Page) => openMerge(page, 'Rome trip', 'Italy'),
    chips: [/Italy/],
    rows: 3,
  },
  {how: 'deleted', open: (page: Page) => openDelete(page, 'Rome trip'), chips: [], rows: 4},
])
  test(`closing the sheet after a reload leaves no filter on a tag ${how} before it`, async ({
    page,
    bankData,
  }) => {
    await bankData(travels());
    await page.goto(filteredBy(await tagNamed(page, 'Rome trip')));
    const sheet = await open(page);
    await sheet.commit.click();
    await expect(sheet.edit('Rome trip')).toHaveCount(0);
    await expect(sheet.step('Tags')).toBeVisible();
    await page.reload();
    await expect(sheet.edit('Italy')).toBeVisible();
    await sheet.close.click();
    await expect(transactionList(page).rows).toHaveCount(rows);
    await expect(transactionList(page).chips).toHaveText(chips);
  });

test('Merge offers every other tag, counts a payment with both once, and the list, its chip and its address take the kept tag, also after a reload', async ({
  page,
  bankData,
}) => {
  await bankData(travels());
  const [rome, italy] = [await tagNamed(page, 'Rome trip'), await tagNamed(page, 'Italy')];
  await page.goto(filteredBy(rome));
  await expect(transactionList(page).rows).toHaveCount(2);
  const sheet = await openEdit(page, 'Rome trip');
  await sheet.merge.click();
  await expect(sheet.root.getByRole('option')).toHaveText(['Italy', 'Lisbon']);
  await sheet.target('Italy').click();
  await expect(sheet.merged).toContainText('3 transactions');
  await expect(sheet.root).toContainText('1 transaction has both tags.');
  await expect(sheet.root.getByRole('definition')).toHaveText([
    '2 transactions',
    '2 transactions',
    '3 transactions',
  ]);
  await expect(sheet.merged.locator('[data-tag-label]')).toHaveText('Italy');
  await expect(sheet.commit).toHaveAccessibleName('Merge tags');
  await expectAccessible(page);
  await errorReply(page, MERGE);
  await sheet.commit.click();
  await expect(sheet.failure).toHaveText("Couldn't merge the tags. Try again.");
  await expect(sheet.commit).toBeFocused();
  expect(await countAfterToasts(page, toasts(page))).toBe(0);
  await page.unroute(MERGE);
  await sheet.commit.click();
  await expect(sheet.step('Tags')).toContainText('Merged Rome trip into Italy');
  await expect(sheet.edit('Italy')).toHaveAccessibleName('Edit Italy with 3 transactions');
  await expect(sheet.edit('Rome trip')).toHaveCount(0);
  await sheet.close.click();
  await expect(filterChip(page, 'Italy')).toBeVisible();
  await expect(transactionList(page).rows).toHaveCount(3);
  expect(page.url()).toContain(italy.id);
  expect(page.url()).not.toContain(rome.id);
  await page.reload();
  await expect(transactionList(page).rows).toHaveCount(3);
});

test('a merge whose result can’t be counted can be counted again or done anyway', async ({
  page,
  bankData,
}) => {
  await bankData(travels());
  await errorReply(page, BOTH);
  await page.clock.install();
  const sheet = await openMergeByAddress(page, 'Rome trip', 'Italy');
  await pastTheRetries(page, sheet.failure);
  await expect(sheet.failure).toContainText(BOTH_FAILED);
  await expect(sheet.merged).toContainText('Not counted');
  await expect(sheet.commit).toBeEnabled();
  await page.unroute(BOTH);
  await sheet.root.getByRole('button', {name: 'Try again'}).click();
  await expect(sheet.merged).toContainText('3 transactions');
});

test('a merge left behind finishes and says so', async ({page, bankData}) => {
  await bankData(travels());
  const sheet = await openMergeByAddress(page, 'Rome trip', 'Italy');
  const release = await holdRequests(page, MERGE);
  try {
    await sheet.commit.click();
    await expect(sheet.commit).toHaveAccessibleName('Merging…');
    await sheet.close.click();
    await expect(sheet.root).toHaveCount(0);
    await openEdit(page, 'Rome trip');
    await expect(sheet.merge).toBeDisabled();
    await expect(sheet.remove).toBeDisabled();
    await expect(sheet.commit).toBeDisabled();
  } finally {
    release();
  }
  await expect(sheet.step('Tags')).toBeVisible();
  await expect(sheet.edit('Rome trip')).toHaveCount(0);
  await sheet.close.click();
  await expect(toasts(page)).toHaveText('Merged Rome trip into Italy');
});

for (const {what, url, open, says} of [
  {
    what: 'merge',
    url: MERGE,
    open: (page: Page) => openMerge(page, 'Rome trip', 'Italy'),
    says: 'Merged Rome trip into Italy',
  },
  {
    what: 'delete',
    url: ONE_TAG,
    open: (page: Page) => openDelete(page, 'Rome trip'),
    says: 'Deleted Rome trip',
  },
])
  test(`a ${what} that finishes while its sheet is closing says so once in a notice`, async ({
    page,
    bankData,
  }) => {
    await bankData(travels());
    await page.goto('/transactions');
    const sheet = await open(page);
    await slowStepsBack(page);
    const release = await holdRequests(page, url);
    try {
      await sheet.commit.click();
      await expect.poll(() => release.held.length).toBe(1);
      await sheet.close.click();
    } finally {
      release();
    }
    await expect(toasts(page)).toHaveText(says);
    await expect(sheet.root).toBeHidden();
    await expect(page).toHaveURL(/\/transactions$/);
    expect(await countAfterToasts(page, toasts(page))).toBe(1);
  });

test('deleting a tag says what it touches and why it failed, then takes the tag from the list, the filter and its rows', async ({
  page,
  bankData,
}) => {
  await bankData(travels());
  await page.goto(filteredBy(await tagNamed(page, 'Rome trip')));
  const sheet = await openEdit(page, 'Rome trip');
  await sheet.remove.click();
  const confirm = sheet.step('Delete tag');
  await expect(confirm.getByRole('paragraph')).toHaveText(
    'Rome trip will be removed from 2 transactions.',
  );
  await expectAccessible(page);
  await errorReply(page, ONE_TAG, {method: 'DELETE'});
  await sheet.commit.click();
  await expect(sheet.failure).toHaveText("Couldn't delete the tag. Try again.");
  await expect(sheet.commit).toBeFocused();
  expect(await countAfterToasts(page, toasts(page))).toBe(0);
  await page.unroute(ONE_TAG);
  await sheet.back.click();
  await expect(sheet.remove).toBeFocused();
  await sheet.remove.click();
  await sheet.commit.click();
  await expect(sheet.step('Tags')).toContainText('Deleted Rome trip');
  await expect(sheet.edit('Rome trip')).toHaveCount(0);
  await sheet.close.click();
  await expect(page).toHaveURL(/\/transactions$/);
  await expect(transactionList(page).chips).toHaveCount(0);
  await expect(transactionList(page).rows).toHaveCount(4);
  await expect(transactionRow(page, 'Example Hotel').open).not.toHaveAccessibleName(/Rome/);
});

test('deleting a tag far down the list says so where it can be seen', async ({page, bankData}) => {
  await bankData(travels());
  await addTags(
    page,
    Array.from({length: 24}, (_, index) => `Tag ${String(index + 1).padStart(2, '0')}`),
  );
  await page.setViewportSize(PHONE);
  await page.goto('/transactions');
  const sheet = await openDelete(page, 'Tag 20');
  await sheet.commit.click();
  await expect(sheet.edit('Tag 20')).toHaveCount(0);
  await expect(sheet.edit('Tag 21')).toBeInViewport({ratio: 1});
  await expect(sheet.root.getByText('Deleted Tag 20')).toBeInViewport({ratio: 1});
});

for (const {name, lose, saved} of [
  {
    name: 'a new tag',
    lose: async (page: Page) => {
      const sheet = await openTags(page);
      await sheet.newTag.click();
      await sheet.name.fill('Example new');
      return {sheet, url: TAGS, method: 'POST'};
    },
    saved: 'Example new',
  },
  {
    name: 'a renamed tag',
    lose: async (page: Page) => {
      const sheet = await openEdit(page, 'Rome trip');
      await sheet.name.fill('Example new');
      return {sheet, url: ONE_TAG, method: 'PATCH'};
    },
    saved: 'Example new',
  },
])
  test(`${name} whose answer got lost says to check, and is in the list`, async ({
    page,
    bankData,
  }) => {
    await bankData(travels());
    await page.goto('/transactions');
    const {sheet, url, method} = await lose(page);
    await loseReplies(page, url, {method});
    await sheet.commit.click();
    await expect(sheet.failure).toHaveText(UNCONFIRMED);
    await page.unroute(url);
    await sheet.back.click();
    await expect(sheet.edit(saved)).toBeVisible();
  });

test('a merge whose answer got lost ends as merged, without a second one', async ({
  page,
  bankData,
}) => {
  await bankData(travels());
  await page.goto('/transactions');
  const sheet = await openMerge(page, 'Rome trip', 'Italy');
  const merges = await loseReplies(page, MERGE, {method: 'POST'});
  await sheet.commit.click();
  await expect(sheet.step('Tags')).toContainText('Merged Rome trip into Italy');
  await expect(sheet.edit('Italy')).toHaveAccessibleName('Edit Italy with 3 transactions');
  expect(merges).toHaveLength(1);
});

test.describe('while the page that Back leads to is still loading', () => {
  const openDeleteAfterAccounts = async (page: Page) => {
    const accounts = await holdRequests(page, '**/assets/accounts-*.js');
    await page.goto('/');
    await sidebar(page).link('Accounts').click();
    await expect(page).toHaveURL(/\/accounts$/);
    await sidebar(page).link('Transactions').click();
    await openDelete(page, 'Rome trip');
    return accounts;
  };
  const backToAccounts = async (page: Page) => {
    await page.evaluate(() => history.go(1 - (history.state as {__TSR_index: number}).__TSR_index));
    await expect(page).toHaveURL(/\/accounts$/);
  };

  test('a deletion whose answer got lost is told once', async ({page, bankData}) => {
    await bankData(travels());
    const accounts = await openDeleteAfterAccounts(page);
    await loseReplies(page, ONE_TAG, {method: 'DELETE'});
    const release = await holdRequests(page, ONE_TAG, {method: 'DELETE'});
    try {
      await organizeSheet(page).commit.click();
      await expect.poll(() => release.held.length).toBe(1);
      await backToAccounts(page);
      release();
      await nextFrames(page);
    } finally {
      release();
      accounts();
    }
    await expect(toasts(page)).toContainText(MAY_NOT_BE_SAVED);
    await nextFrames(page);
    await expect(shownAndWaitingToasts(page)).toContainText([MAY_NOT_BE_SAVED]);
  });

  test('a tag that another device deleted keeps nobody from leaving', async ({page, bankData}) => {
    await bankData(travels());
    const accounts = await openDeleteAfterAccounts(page);
    try {
      await backToAccounts(page);
      await deleteElsewhere(page, await tagNamed(page, 'Rome trip'));
      const read = page.waitForResponse(TAGS);
      await refocus(page);
      await (await read).finished();
      await nextFrames(page);
    } finally {
      accounts();
    }
    await expect(page.getByRole('heading', {level: 1, name: 'Accounts'})).toBeVisible();
    await expect(page).toHaveURL(/\/accounts$/);
  });
});

test('on a phone, Edit tag opens without the keyboard and New tag opens ready to type', async ({
  page,
  bankData,
}) => {
  await bankData(travels());
  await page.setViewportSize(PHONE);
  await page.goto('/transactions');
  const sheet = await openEdit(page, 'Italy');
  await expect(sheet.root.locator(':focus')).toHaveCount(1);
  await expect(sheet.name).not.toBeFocused();
  await sheet.back.click();
  await expect(sheet.edit('Italy')).toBeFocused();
  await sheet.newTag.click();
  await expect(sheet.name).toBeFocused();
});

test('the steps slide in and back within one sheet, a double click goes one step, and Escape goes back a step, then closes it to the More button', async ({
  page,
  bankData,
}) => {
  await bankData(travels());
  await page.emulateMedia({reducedMotion: 'no-preference'});
  await page.goto('/transactions');
  const sheet = await openTags(page);
  const layer = page.locator('[data-layer]').first();
  await animationsSettled(layer);
  const seen = await watchSteps(layer);
  await sheet.edit('Rome trip').click();
  await expect(sheet.merge).toBeVisible();
  await animationsSettled(layer);
  await sheet.merge.dblclick();
  await expect(sheet.step('Merge into')).toBeVisible();
  await animationsSettled(layer);
  await expect(page).toHaveURL(/organize=merge-tag&tag=[^&]+$/);
  await sheet.back.click();
  await expect(sheet.merge).toBeFocused();
  await animationsSettled(layer);
  expect((await seen()).from).toEqual(['right', 'right', 'left']);
  await expect(page.locator('[data-layer]')).toHaveCount(1);
  await page.keyboard.press('Escape');
  await expect(sheet.edit('Rome trip')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(sheet.root).toHaveCount(0);
  await expect(page).toHaveURL(/\/transactions$/);
  await expect(transactionList(page).more).toBeFocused();
});

test('a tag opened by its address loads again after a failure, an unknown one shows the list, and Close stays on Transactions', async ({
  page,
  bankData,
}) => {
  await bankData(travels());
  const {id} = await tagNamed(page, 'Italy');
  await errorReply(page, TAGS, {method: 'GET'});
  await page.clock.install();
  await page.goto(`/transactions?organize=edit-tag&tag=${id}`);
  const sheet = organizeSheet(page);
  await pastTheRetries(page, sheet.root.getByRole('heading', {name: "Couldn't load the tag"}));
  await expect(sheet.root.locator('footer')).toHaveCSS('border-top-color', 'rgba(0, 0, 0, 0)');
  await page.unroute(TAGS);
  await sheet.root.getByRole('button', {name: 'Try again'}).click();
  await expect(sheet.name).toHaveValue('Italy');
  await sheet.back.click();
  await expect(sheet.step('Tags')).toBeVisible();
  await page.goto('/transactions?organize=edit-tag&tag=00000000-0000-4000-8000-000000000000');
  await expect(sheet.step('Tags')).toBeVisible();
  await expect(sheet.edit('Italy')).toBeVisible();
  await sheet.close.click();
  await expect(page).toHaveURL(/\/transactions$/);
});
