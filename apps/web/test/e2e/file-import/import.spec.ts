import type {Page} from '@playwright/test';
import type {
  BankConnection,
  ErrorResponse,
  TestBankDataRequest,
  UpdateBankAccountRequest,
} from '@wisp/contracts';

import {
  API_URL,
  APP_ORIGIN_HEADERS,
  accountsPage,
  expect,
  sidebar,
  statementImport,
  test,
} from '../../fixtures';
import {
  FILE_IMPORT_OFF,
  errorReply,
  fulfillJson,
  holdRequests,
  outsideService,
  stackSetting,
} from '../../utils/api-mocks';
import {nextFrames} from '../../utils/bank-refresh';
import {runClock} from '../../utils/clock';
import {sentForm} from '../../utils/file-import';
import {
  animationsSettled,
  boxOf,
  cellStarts,
  expectLoaded,
  layoutShifts,
  setTextSize,
} from '../../utils/layout';
import {
  EXAMPLE_IBAN,
  camt053,
  daysAgo,
  importStatements,
  statementFile,
  watchImportPosts,
} from '../../utils/statement-files';
import {countAfterToasts, toasts} from '../../utils/toasts';

const RANGE = '4 May – 20 Jul 2026';

const MAY = statementFile(
  'statement-may.xml',
  camt053({
    opening: '1000.00',
    closing: '3464.50',
    entries: [
      {amount: '2500.00', day: '2026-05-04', info: 'Example Employer'},
      {amount: '-35.50', day: '2026-05-20', info: 'Example Market'},
    ],
  }),
);
const JUNE = statementFile(
  'statement-june.xml',
  camt053({
    opening: '3464.50',
    closing: '3437.25',
    entries: [
      {amount: '-20.00', day: '2026-06-10', info: 'Example Shop', reference: 'FILE-REF-2'},
      {amount: '-7.25', day: '2026-06-12', info: 'Example Kiosk'},
    ],
  }),
);
const JULY = statementFile(
  'statement-july.xml',
  camt053({
    opening: '3437.25',
    closing: '3424.75',
    entries: [{amount: '-12.50', day: '2026-07-20', info: 'Example Cafe'}],
  }),
);

const SYNCED_HOLDER: TestBankDataRequest = {
  bankName: 'Example Bank',
  accounts: [
    {
      name: 'Example Holder',
      iban: EXAMPLE_IBAN,
      cashAccountType: 'CACC',
      transactions: [
        {amount: '-35.50', bookingDate: '2026-05-20', description: 'Example Market'},
        {
          amount: '-20.00',
          bookingDate: '2026-06-10',
          description: 'Example Shop',
          entryReference: 'BANK-REF-1',
        },
      ],
    },
  ],
};

test.describe('importing statement files', () => {
  // Playwright: page.route misses requests a service worker answers.
  test.use({serviceWorkers: 'block', timezoneId: 'Europe/Amsterdam'});

  for (const width of [1440, 390])
    test(`leaves the page as it was while the deployment has import off, without moving it as it answers, at ${width}px`, async ({
      page,
      freshAccount: _account,
    }) => {
      await page.setViewportSize({width, height: 900});
      await importStatements(page.request, [
        statementFile(
          'statement.xml',
          camt053({entries: [{amount: '-12.50', day: '2026-03-02', info: 'Example Shop'}]}),
        ),
      ]);
      let release!: () => void;
      const released = new Promise<void>((resolve) => (release = resolve));
      let probes = 0;
      await stackSetting(page, `${API_URL}/bank-imports`, async (route) => {
        probes += 1;
        await released;
        await fulfillJson<ErrorResponse>(route, FILE_IMPORT_OFF, 404);
      });

      const accounts = accountsPage(page);
      const bank = accounts.bank('Unknown bank');
      try {
        await page.goto('/accounts');
        await expect(bank).toBeVisible();
        await expect(accounts.total).not.toHaveAttribute('aria-busy');
        await expect(bank).toContainText('Imported · up to 2 Mar');
        await animationsSettled(bank);
        const before = await boxOf(bank);
        await expect(page.getByRole('button', {name: /Import/})).toHaveCount(0);

        const importOff = page.waitForResponse((response) =>
          response.url().endsWith('/bank-imports'),
        );
        release();
        const answer = await importOff;
        expect(answer.status()).toBe(404);
        await answer.finished();
        await nextFrames(page);
        await animationsSettled(bank);
        expect(layoutShifts(before, await boxOf(bank))).toEqual([]);
      } finally {
        release();
      }
      await expect(page.getByRole('button', {name: /Import/})).toHaveCount(0);
      expect(await countAfterToasts(page, toasts(page))).toBe(0);
      expect(probes).toBe(1);
    });

  function importRetries(page: Page) {
    let answered = 0;
    page.on('response', (response) => {
      if (response.url() === `${API_URL}/bank-imports`) answered += 1;
    });
    return async () => {
      for (let retry = 1; retry <= 3; retry += 1) {
        await expect.poll(() => answered).toBe(retry);
        await runClock(page, 5_000);
      }
      await expect.poll(() => answered).toBe(4);
      await runClock(page, 1_000);
      return answered;
    };
  }

  test("shows file import while its route answers with the API's own error", async ({
    page,
    freshAccount: _account,
  }) => {
    await page.clock.install();
    await errorReply(page, `${API_URL}/bank-imports`, {
      body: {statusCode: 500, message: 'Internal server error'},
    });
    const waitOutRetries = importRetries(page);

    await page.goto('/settings/data');
    await waitOutRetries();

    await expect(
      page.getByRole('region', {name: 'Imports'}).getByText("Couldn't load your imports"),
    ).toBeVisible();
  });

  test('shows nothing of file import while a proxy answers its route', async ({
    page,
    freshAccount: _account,
  }) => {
    await page.clock.install();
    await outsideService(page, `${API_URL}/bank-imports`, (route) =>
      route.fulfill({status: 502, contentType: 'text/html', body: '<h1>502 Bad Gateway</h1>'}),
    );
    const waitOutRetries = importRetries(page);

    await page.goto('/settings/data');
    const answered = await waitOutRetries();
    await page.clock.resume();
    await expect(page.getByRole('heading', {name: 'Data', level: 2})).toBeVisible();
    await nextFrames(page);

    expect(answered).toBe(4);
    await expect(page.getByRole('region', {name: 'Imports'})).toHaveCount(0);
  });

  test('reads chosen files and lists the account they go to for renaming, before importing anything', async ({
    page,
    bankData,
  }) => {
    await bankData(SYNCED_HOLDER);
    const sent = await watchImportPosts(page);

    await page.goto('/accounts');
    const files = statementImport(page);
    const dialog = files.sheet;
    await files.open();
    await expect(dialog.getByText('Drop statement files here')).toBeVisible();
    await expect(
      dialog.getByText('Statement files from your bank, several at once or in a zip.'),
    ).toBeVisible();
    const aiNotice = dialog.getByRole('note', {name: 'What Wisp sends to the AI'});
    await expect(aiNotice).toContainText(
      'Wisp sends each new transaction to an AI service, which picks its category. The privacy notice says which service, where it is, and what transactions can reveal about you.',
    );
    await expect(aiNotice).toContainText(
      "When Wisp reads a file it doesn't know, it sends a masked sample of the file to the AI. Finding merchant logos sends merchant names. You can turn AI categorization off in Settings, under Categories.",
    );
    await expect(aiNotice.getByRole('link', {name: 'privacy notice'})).toHaveAttribute(
      'href',
      '/privacy',
    );
    await files.fileInput.setInputFiles([MAY, JUNE, JULY]);

    await expect(files.checkHeading).toBeVisible();
    await expect(dialog).toContainText(
      `5 transactions from ${RANGE}. Rename an account if you like.`,
    );
    await expect(files.foundAccounts).toHaveCount(1);
    const found = files.foundAccounts.first();
    await expect(found).toContainText('Matched');
    await expect(found).toContainText(
      `Example Bank · Current account · EUR · 5 transactions · ${RANGE}`,
    );
    await expect(found.getByRole('textbox', {name: 'Name of account 1'})).toHaveValue(
      'Example Holder',
    );
    await expect(dialog).toContainText('You can remove this import from Accounts.');
    expect(sent.previews.map((request) => sentForm(request).files)).toEqual([
      ['statement-may.xml', 'statement-june.xml', 'statement-july.xml'],
    ]);
    expect(sent.uploads).toHaveLength(0);
  });

  test('imports chosen files under the name typed for their account and shows what they added, where they went and when', async ({
    page,
    bankData,
  }) => {
    await bankData(SYNCED_HOLDER);
    const sent = await watchImportPosts(page);
    const release = await holdRequests(page, `${API_URL}/bank-imports`, {method: 'POST'});

    await page.goto('/accounts');
    const files = statementImport(page);
    const dialog = files.sheet;
    await files.open();
    await files.fileInput.setInputFiles([MAY, JUNE, JULY]);
    await files.foundAccounts
      .first()
      .getByRole('textbox', {name: 'Name of account 1'})
      .fill('Example everyday account');
    try {
      await dialog.getByRole('button', {name: 'Import 5 transactions'}).click();

      await expect(files.importing).toBeDisabled();
      await expect(files.chosenFiles).toHaveCount(3);
    } finally {
      release();
    }

    await expect(dialog.getByRole('heading', {name: 'Imported 3 files'})).toBeVisible();
    for (const [label, value] of [
      ['New transactions', '3'],
      ['Already in Wisp', '1'],
      ['Possible duplicates', '1'],
    ])
      await expect(files.fact(label)).toContainText(value);
    await expect(files.fact('Possible duplicates').getByText('1', {exact: true})).toHaveClass(
      /text-warning/,
    );
    await expect(dialog.getByRole('definition').filter({hasText: RANGE})).toBeVisible();
    await expect(files.wentTo).toHaveCount(1);
    await expect(files.wentTo).toContainText('Example everyday account');
    await expect(files.wentTo).toContainText('Current account · EUR · Example Bank');
    await expect(dialog.getByRole('button', {name: 'Review 1 possible duplicate'})).toBeVisible();
    await expect(dialog.getByRole('button', {name: 'Remove import'})).toBeVisible();
    await expect(dialog.getByRole('region', {name: 'Balances'})).toHaveCount(0);
    await expect(dialog.getByText(/^Balance of/)).toHaveCount(0);
    expect(sent.uploads.map(sentForm)).toEqual([
      {
        files: ['statement-may.xml', 'statement-june.xml', 'statement-july.xml'],
        fields: {bankId: 'other'},
      },
    ]);

    await files.done.click();
    await expect(dialog).toBeHidden();
    await expect(sidebar(page).addData).toBeFocused();
    const stored = (await (
      await page.request.get(`${API_URL}/bank-connections`)
    ).json()) as BankConnection[];
    expect(stored.flatMap(({bankAccounts}) => bankAccounts.map(({alias}) => alias))).toEqual([
      'Example everyday account',
    ]);
  });

  test("Settings › Data lists an import with its account's name, the day and its possible duplicates", async ({
    page,
    bankData,
  }) => {
    const {connectionId, bankAccounts} = await bankData(SYNCED_HOLDER);
    await importStatements(page.request, [MAY, JUNE, JULY]);
    const renamed = await page.request.patch(
      `${API_URL}/bank-connections/${connectionId}/accounts/${bankAccounts[0].id}`,
      {
        data: {alias: 'Example everyday account'} satisfies UpdateBankAccountRequest,
        headers: APP_ORIGIN_HEADERS,
      },
    );
    expect(renamed.ok()).toBe(true);

    await page.goto('/settings/data');
    const row = page.getByRole('region', {name: 'Imports'}).getByRole('button').first();
    await expect(row).toContainText('3 files · 3 new');
    await expect(row).toContainText('Today · Example everyday account · 1 possible duplicate');
  });

  test('once a file is imported, Add data leaves out the AI notice', async ({
    page,
    freshAccount: _account,
  }) => {
    await importStatements(page.request, [MAY]);
    const importList = page.waitForResponse(
      (response) => response.url() === `${API_URL}/bank-imports` && response.ok(),
    );
    await page.goto('/accounts');
    await importList;
    await expect(page.getByRole('button', {name: 'Import a newer file'})).toBeVisible();
    const files = statementImport(page);
    await files.open();
    await expect(files.sheet.getByText('Drop statement files here')).toBeVisible();
    await expect(files.sheet.getByRole('note', {name: 'What Wisp sends to the AI'})).toHaveCount(0);
  });

  test('after a first import in francs, Home opened without a reload keeps the columns its grey rows had', async ({
    page,
    freshAccount: _account,
  }) => {
    await setTextSize(page, '150%');
    await page.setViewportSize({width: 1000, height: 900});
    await page.goto('/accounts');
    const files = statementImport(page);
    await files.open();
    await files.fileInput.setInputFiles([
      statementFile(
        'statement-francs.xml',
        camt053({
          currency: 'CHF',
          entries: [{amount: '-1234.00', day: daysAgo(0), info: 'Example Market'}],
        }),
      ),
    ]);
    await files.confirm();
    await files.done.click();
    await expect(files.sheet).toBeHidden();

    const release = await holdRequests(page, '**/bank-transactions?**');
    try {
      await sidebar(page).link('Home').click();
      const grey = page.locator('[data-bones="latest"] [data-bone-row] > div').first();
      await expect(grey).toBeVisible();
      const waiting = await cellStarts(grey);
      release();
      const row = page.locator('[data-transaction-row]').first();
      await expect(row).toBeVisible();
      await expectLoaded(page.getByRole('main'));
      expect(layoutShifts(waiting, await cellStarts(row))).toEqual([]);
    } finally {
      release();
    }
  });

  test('says when everything in the files was already there', async ({
    page,
    freshAccount: _account,
  }) => {
    await importStatements(page.request, [MAY, JUNE]);
    await page.goto('/accounts');
    const files = statementImport(page);
    await files.open();
    await files.fileInput.setInputFiles([MAY, JUNE]);
    await files.confirm();

    await expect(files.sheet.getByRole('heading', {name: 'Imported 2 files'})).toBeVisible();
    for (const [label, value] of [
      ['New transactions', 'None'],
      ['Already in Wisp', '4'],
    ])
      await expect(files.fact(label)).toContainText(value);
    await expect(files.sheet.getByRole('button', {name: /possible duplicate/})).toHaveCount(0);
    await expect(files.done).toHaveCSS('background-color', await bgOf(page, 'bg-primary'));
  });

  test('names where statements leave out transactions, with the days and what they add up to', async ({
    page,
    freshAccount: _account,
  }) => {
    await page.goto('/accounts');
    const files = statementImport(page);
    await files.open();
    await files.fileInput.setInputFiles([
      statementFile(
        'statement-march.xml',
        camt053({
          opening: '1000.00',
          closing: '975.00',
          entries: [{amount: '-25.00', day: '2026-03-02', info: 'Example Shop'}],
        }),
      ),
      statementFile(
        'statement-april.xml',
        camt053({
          opening: '900.00',
          closing: '890.00',
          entries: [{amount: '-10.00', day: '2026-03-10', info: 'Example Cafe'}],
        }),
      ),
    ]);
    await files.confirm();

    const gaps = files.sheet.getByRole('note', {name: 'No statement for some days'});
    await expect(gaps).toContainText(
      "Your statements don't cover these days, so their transactions aren't in Wisp. The balances before and after show what they add up to.",
    );
    await expect(gaps.getByRole('listitem')).toHaveText([
      /^2 Mar – 10 Mar 2026\s*-€75\.00 not in Wisp$/,
    ]);
    await expect(files.sheet.getByText('New transactions')).toBeVisible();

    await gaps.getByRole('button', {name: 'Import a statement'}).click();
    await expect(files.fact('New transactions')).toBeHidden();
    await expect(files.fileInput).toBeAttached();
  });
});

async function bgOf(page: Page, className: string) {
  return page.evaluate((name) => {
    const probe = document.createElement('span');
    probe.className = name;
    document.body.append(probe);
    const color = getComputedStyle(probe).backgroundColor;
    probe.remove();
    return color;
  }, className);
}
