import type {Locator, Page} from '@playwright/test';
import type {
  BankAccountJoinRequest,
  TestBankAccountInput,
  TestBankDataRequest,
  TestBankDataResponse,
  TestBankTransactionInput,
  UpdateBankAccountRequest,
} from '@wisp/contracts';

import {API_URL, APP_ORIGIN_HEADERS, accountsPage, addDataPage, expect, test} from '../../fixtures';
import {expectAccessible} from '../../utils/accessibility';
import {errorReply, mockBankRefresh} from '../../utils/api-mocks';
import {
  animationsSettled,
  boxOf,
  dragFingerDown,
  expectNoHorizontalOverflow,
  pageScroller,
} from '../../utils/layout';
import {EXAMPLE_IBAN} from '../../utils/statement-files';

const BANK = 'Example Bank';
const QUESTION = 'Join accounts you already import?';

const rows = (count: number, from: string, through: string): TestBankTransactionInput[] =>
  [from, ...Array<string>(Math.max(count - 2, 0)).fill('2025-05-01'), through]
    .slice(0, count)
    .map((bookingDate) => ({amount: '-5.00', bookingDate}));

async function importedAtBank(
  page: Page,
  bankData: (request: {statementFiles: true; accounts: TestBankAccountInput[]}) => Promise<{
    connectionId: string;
    bankAccounts: {id: string}[];
  }>,
  accounts: TestBankAccountInput[],
) {
  const files = await bankData({statementFiles: true, accounts});
  for (const {id} of files.bankAccounts) {
    const named = await page.request.patch(
      `${API_URL}/bank-connections/${files.connectionId}/accounts/${id}`,
      {data: {bankName: BANK} satisfies UpdateBankAccountRequest, headers: APP_ORIGIN_HEADERS},
    );
    expect(named.ok()).toBe(true);
  }
  return files.bankAccounts.map(({id}) => id);
}

async function expectListCentred(dialog: Locator) {
  const [outer, list] = await Promise.all([boxOf(dialog), boxOf(dialog.getByRole('list'))]);
  const left = list.x - outer.x;
  const right = outer.x + outer.width - (list.x + list.width);
  expect(Math.abs(left - right)).toBeLessThanOrEqual(1);
}

async function scrollList(page: Page, list: Locator, dialog: Locator, width: number) {
  const box = await boxOf(list);
  const middle = {x: box.x + box.width / 2, y: box.y + box.height / 2};
  if (width > 640 || page.context().browser()?.browserType().name() !== 'chromium') {
    await page.mouse.move(middle.x, middle.y);
    await page.mouse.wheel(0, 2000);
    return;
  }
  await animationsSettled(dialog);
  await dragFingerDown(page, middle, -box.height * 0.4);
}

test.use({serviceWorkers: 'block'});

test.beforeEach(async ({page}) => {
  await mockBankRefresh(page);
});

async function bankWithImportedAccounts(
  page: Page,
  bankData: (data: TestBankDataRequest) => Promise<TestBankDataResponse>,
) {
  const synced = await bankData({
    bankName: BANK,
    accounts: [
      {name: 'K. Example', cashAccountType: 'CACC', maskedIdentifier: 'NL** **** **** 1234'},
      {name: 'K. Example', cashAccountType: 'SVGS', maskedIdentifier: 'NL** **** **** 5678'},
      {
        name: 'K. Example',
        cashAccountType: 'CARD',
        iban: EXAMPLE_IBAN,
        maskedIdentifier: 'NL** **** **** 9012',
      },
    ],
  });
  const [syncedChecking, syncedSavings, syncedCard] = synced.bankAccounts.map(({id}) => id);
  const [importedCurrent, importedWallet, importedPot] = await importedAtBank(page, bankData, [
    {
      name: 'Example Current',
      iban: EXAMPLE_IBAN,
      transactionsFetchedThrough: '2025-10-31',
      transactions: rows(21, '2025-01-03', '2025-10-31'),
    },
    {
      name: 'Example Wallet',
      cashAccountType: 'SVGS',
      transactions: rows(1, '2025-06-01', '2025-06-01'),
    },
    {name: 'Example Pot', transactions: rows(8, '2025-01-02', '2025-10-31')},
  ]);
  return {syncedChecking, syncedSavings, syncedCard, importedCurrent, importedWallet, importedPot};
}

function recordJoinAnswers(page: Page) {
  const answers: unknown[] = [];
  page.on('request', (request) => {
    if (request.url() === `${API_URL}/bank-connections/join`) answers.push(request.postDataJSON());
  });
  return answers;
}

const joinDialog = (page: Page) => {
  const dialog = page.getByRole('dialog', {name: QUESTION});
  const into = dialog.getByRole('group', {name: 'Join Example Pot into'});
  return {
    dialog,
    entries: dialog.getByRole('list').locator(':scope > li'),
    into,
    option: (text: string) => into.locator('label').filter({hasText: text}),
  };
};

for (const width of [1440, 390]) {
  test(`after a bank's approval, asks which imported account joins which of its accounts, and Not now joins none and leaves a Review line, at ${width}px`, async ({
    page,
    bankData,
  }) => {
    await page.setViewportSize({width, height: 900});
    await bankWithImportedAccounts(page, bankData);
    const answers = recordJoinAnswers(page);

    await page.goto('/accounts?result=connected');
    const {dialog, entries, into} = joinDialog(page);
    await expect(dialog).toContainText(
      `Joining turns the two into one account. Your imported transactions stay, and new ones come from ${BANK}. ` +
        `For days that are in both, the transactions from ${BANK} are kept, with your categories, notes and tags.`,
    );
    await expect(addDataPage(page).root).toHaveCount(0);
    await expect(entries).toHaveCount(3);
    await expectListCentred(dialog);
    await expect(entries.nth(0)).toContainText(
      'Example CurrentImported · 21 transactions, 3 Jan 2025 to 31 Oct 2025',
    );
    await expect(entries.nth(0)).toContainText('K. Example · CardSynced · ••9012');
    await expect(entries.nth(0)).toContainText('Same IBAN');
    await expect(entries.nth(0).getByRole('checkbox')).toBeChecked();
    await expect(entries.nth(1)).toContainText(
      'Example WalletImported · 1 transaction, 1 Jun 2025',
    );
    await expect(entries.nth(1)).toContainText('K. Example · SavingsSynced · ••5678');
    await expect(entries.nth(1)).toContainText('Same bank and currency');
    await expect(entries.nth(1).getByRole('checkbox')).not.toBeChecked();
    await expect(into.getByRole('radio')).toHaveCount(3);
    await expect(into.getByRole('radio', {name: 'Keep apart'})).toBeChecked();
    await expect(dialog).toContainText(
      "Joining can't be undone. Accounts you leave unticked stay apart, and you won't be asked about them again.",
    );
    await expectNoHorizontalOverflow(page);
    await dialog.getByRole('button', {name: 'Not now'}).click();
    await expect(dialog).toBeHidden();
    const accounts = accountsPage(page);
    const review = accounts.bank(BANK).getByText(/^You may already import/);
    await expect(review).toContainText('import 3 of these accounts');
    expect(answers).toEqual([]);

    await accounts.account('Example Pot').click();
    await accounts.panel.getByRole('button', {name: 'Delete account'}).click();
    await accounts.typedDelete.fill('DELETE');
    await accounts.removal.getByRole('button', {name: 'Delete account'}).click();
    await expect(review).toContainText('import 2 of these accounts');
  });

  test(`after another bank's approval, keeps a Review line for the accounts not answered instead of asking, at ${width}px`, async ({
    page,
    bankData,
  }) => {
    await page.setViewportSize({width, height: 900});
    await bankWithImportedAccounts(page, bankData);
    await bankData({
      bankName: 'Example Second Bank',
      syncStatus: 'SUCCEEDED',
      accounts: [{name: 'Example Second'}],
    });

    await page.goto('/accounts?result=connected');
    await expect(addDataPage(page).heading('Example Second Bank connected')).toBeFocused();
    await expect(joinDialog(page).dialog).toHaveCount(0);
    await page.goto('/accounts');
    const accounts = accountsPage(page);
    await expect(accounts.bank('Example Second Bank')).toBeVisible();
    await expect(joinDialog(page).dialog).toHaveCount(0);
    await expect(
      accounts.bank(BANK).getByText('You may already import 3 of these accounts'),
    ).toBeVisible();
    await expect(
      accounts
        .account('Example Current')
        .getByText(/^Imported · up to/)
        .filter({visible: true}),
    ).toHaveAttribute('data-tone', 'quiet');
  });

  test(`Review joins the ticked accounts after a failed try, keeps the rest apart and drops the Review line, at ${width}px`, async ({
    page,
    bankData,
  }) => {
    await page.setViewportSize({width, height: 900});
    const {
      syncedChecking,
      syncedSavings,
      syncedCard,
      importedCurrent,
      importedWallet,
      importedPot,
    } = await bankWithImportedAccounts(page, bankData);
    const answers = recordJoinAnswers(page);
    await errorReply(page, `${API_URL}/bank-connections/join`, {
      times: 1,
      body: {statusCode: 500, message: 'Internal server error'},
    });

    await page.goto('/accounts');
    const accounts = accountsPage(page);
    const review = accounts.bank(BANK).getByText('You may already import 3 of these accounts');
    await expect(review).toBeVisible();
    await accounts.bank(BANK).getByRole('button', {name: 'Review'}).click();
    const {dialog, entries, into, option} = joinDialog(page);
    const confirm = dialog.getByRole('button', {name: /^Join|^Keep all apart/});
    await expect(confirm).toHaveText('Join 1 account');
    await entries.nth(1).getByRole('checkbox').click();
    await expect(confirm).toHaveText('Join 2 accounts');
    await option('••5678').click();
    await expect(confirm).toHaveText('Join 3 accounts');
    await option('••1234').click();
    await expect(into.getByRole('radio', {name: /••5678/})).not.toBeChecked();
    await expect(confirm).toHaveText('Join 3 accounts');
    await entries.nth(0).getByRole('checkbox').click();
    await entries.nth(1).getByRole('checkbox').click();
    await option('Keep apart').click();
    await expect(confirm).toHaveText('Keep all apart');
    await entries.nth(0).getByRole('checkbox').click();
    await option('••1234').click();
    await expect(confirm).toHaveText('Join 2 accounts');
    await confirm.click();
    await expect(dialog.getByRole('alert')).toContainText("Couldn't join the accounts");
    await confirm.click();
    await expect(dialog).toBeHidden();
    const pair = (importedAccountId: string, syncedAccountId: string) => ({
      importedAccountId,
      syncedAccountId,
    });
    const answer: BankAccountJoinRequest = {
      join: [pair(importedCurrent, syncedCard), pair(importedPot, syncedChecking)],
      keepApart: [pair(importedWallet, syncedSavings), pair(importedPot, syncedSavings)],
    };
    expect(answers).toEqual([answer, answer]);
    await expect(review).toHaveCount(0);
    await expect(accounts.account('Example Current')).toHaveCount(0);
    await expect(accounts.account('Example Pot')).toHaveCount(0);
    await expect(accounts.account('Example Wallet')).toBeVisible();
    await expectAccessible(page);
  });

  test(`with many imported accounts to ask about, keeps the question and its answer in view and scrolls the list, at ${width}px`, async ({
    page,
    bankData,
  }) => {
    await page.setViewportSize({width, height: width > 640 ? 768 : 844});
    await bankData({
      bankName: BANK,
      accounts: [{name: 'K. Example', maskedIdentifier: 'NL** **** **** 1234'}],
    });
    await importedAtBank(
      page,
      bankData,
      Array.from({length: 12}, (_, index) => ({
        name: `Example Account ${index + 1}`,
        transactions: rows(10, '2025-01-01', '2025-06-30'),
      })),
    );
    await page.goto('/accounts?result=connected');
    const dialog = page.getByRole('dialog', {name: QUESTION});
    await expect(dialog.getByRole('list').locator(':scope > li')).toHaveCount(12);
    const inView = [
      dialog.getByRole('heading', {name: QUESTION}),
      dialog.getByRole('button', {name: 'Keep all apart'}),
    ];
    for (const part of [
      ...inView,
      dialog.getByText("Joining can't be undone."),
      dialog.getByRole('button', {name: 'Not now'}),
    ])
      await expect(part).toBeInViewport({ratio: 1});
    const scroll = dialog.getByTestId('join-pairs-scroll');
    const list = scroll.locator('[data-radix-scroll-area-viewport]').or(scroll).last();
    expect(await list.evaluate((element) => element.scrollHeight > element.clientHeight)).toBe(
      true,
    );
    await expectListCentred(dialog);
    await scrollList(page, list, dialog, width);
    await expect.poll(() => list.evaluate((element) => element.scrollTop)).toBeGreaterThan(0);
    expect(await pageScroller(page).evaluate((element) => element.scrollTop)).toBe(0);
    for (const part of inView) await expect(part).toBeInViewport({ratio: 1});
  });
}
