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
import {expectHomeOpensInPlace} from '../../utils/grey-rows';
import {animationsSettled, boxOf, layoutShifts, setTextSize} from '../../utils/layout';
import {
  EXAMPLE_IBAN,
  camt053,
  daysAgo,
  importStatements,
  statementFile,
  watchImportPosts,
  withAmsterdamYear,
} from '../../utils/statement-files';
import {countAfterToasts, toasts} from '../../utils/toasts';

const RANGE = withAmsterdamYear('4 May – 20 Jul', 2026);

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
        await expect(bank).toContainText('Up to 2 Mar');
        await animationsSettled(bank);
        const before = await boxOf(bank);
        await expect(page.getByRole('button', {name: /^(Import|Add a newer)/})).toHaveCount(0);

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
      await expect(page.getByRole('button', {name: /^(Import|Add a newer)/})).toHaveCount(0);
      expect(await countAfterToasts(page, toasts(page))).toBe(0);
      expect(probes).toBe(1);

      await page.getByRole('link', {name: 'Trends'}).click();
      await expect(page.getByRole('heading', {name: 'Trends', level: 1})).toBeVisible();
      await page.goBack();
      await expect(bank).toContainText('Up to 2 Mar');
      await expect(
        bank.getByRole('button', {name: 'Add statement', includeHidden: true}),
      ).toHaveCount(0);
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

  for (const {who, answer} of [
    {
      who: 'the API answers its route with an error',
      answer: (page: Page) =>
        errorReply(page, `${API_URL}/bank-imports`, {
          body: {statusCode: 500, message: 'Internal server error'},
        }),
    },
    {
      who: 'a proxy answers its route',
      answer: (page: Page) =>
        outsideService(page, `${API_URL}/bank-imports`, (route) =>
          route.fulfill({status: 502, contentType: 'text/html', body: '<h1>502 Bad Gateway</h1>'}),
        ),
    },
  ])
    test(`Your data says the imports couldn't load while ${who}`, async ({
      page,
      freshAccount: _account,
    }) => {
      await page.clock.install();
      await answer(page);
      const waitOutRetries = importRetries(page);

      await page.goto('/settings/data');
      await waitOutRetries();

      await expect(
        page.getByRole('region', {name: 'Imports'}).getByText("Couldn't load your imports"),
      ).toBeVisible();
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
    await expect(files.dropArea).toBeVisible();
    await expect(dialog.getByText('Wisp saves the transactions, not the file.')).toBeVisible();
    await files.fileInput.setInputFiles([MAY, JUNE, JULY]);

    await expect(files.checkHeading).toBeVisible();
    await expect(dialog.getByText('3 files', {exact: true})).toBeVisible();
    await expect(dialog.getByText(RANGE, {exact: true})).toBeVisible();
    for (const [label, count] of [
      ['New', '3'],
      ['Already in Wisp', '1'],
      ['Possible duplicates', '1'],
    ])
      await expect(files.fact(label)).toContainText(count);
    await expect(
      dialog.getByText('1 may already be in Wisp. You compare it after importing.'),
    ).toBeVisible();
    await expect(files.foundAccounts).toHaveCount(1);
    const found = files.foundAccounts.first();
    await expect(found).toContainText('Matched');
    await expect(found).toContainText(
      'Example Bank · Current account · ••4300 · EUR · 5 transactions',
    );
    await expect(found.getByRole('textbox', {name: 'Account name'})).toHaveValue('Example Holder');
    await expect(dialog.getByRole('button', {name: 'Import 3 transactions'})).toBeEnabled();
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
      .getByRole('textbox', {name: 'Account name'})
      .fill('Example everyday account');
    try {
      await dialog.getByRole('button', {name: 'Import 3 transactions'}).click();

      await expect(files.importing).toHaveAttribute('aria-disabled', 'true');
      await expect(files.checkHeading).toBeVisible();
      await expect(files.foundAccounts.first().getByRole('textbox')).toHaveValue(
        'Example everyday account',
      );
    } finally {
      release();
    }

    await expect(dialog.getByRole('heading', {name: 'Statements imported'})).toBeVisible();
    for (const [label, value] of [
      ['New', '3'],
      ['Already in Wisp', '1'],
      ['Possible duplicates', '1'],
    ])
      await expect(files.fact(label)).toContainText(value);
    await expect(dialog.getByText(RANGE, {exact: true})).toBeVisible();
    await expect(files.wentTo).toHaveCount(1);
    await expect(files.wentTo).toContainText('Example everyday account');
    await expect(files.wentTo).toContainText('Current account · ••4300 · EUR · Example Bank');
    await expect(dialog.getByRole('button', {name: /^1 possible duplicate/})).toBeVisible();
    await expect(dialog.getByRole('button', {name: 'Delete import'})).toBeVisible();
    await expect(files.balance).toHaveCount(0);
    await expect(files.reminder).toHaveCount(0);
    expect(sent.uploads.map(sentForm)).toMatchObject([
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

  test('files that are all in Wisp already say so on the check, and can still be imported', async ({
    page,
    bankData,
  }) => {
    await bankData(SYNCED_HOLDER);
    await importStatements(page.request, [JULY]);
    await page.goto('/accounts');
    const files = statementImport(page);
    await files.open();
    await files.fileInput.setInputFiles([JULY]);
    await expect(files.checkHeading).toBeVisible();
    await expect(
      files.sheet.getByText('Everything in this file is already in Wisp.'),
    ).toBeVisible();
    await expect(files.sheet.getByText(/^1 transaction\s· /)).toBeVisible();
    await files.sheet.getByRole('button', {name: 'Import this file'}).click();
    await expect(files.sheet.getByRole('heading', {name: 'Statement imported'})).toBeVisible();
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
    const row = page.getByRole('region', {name: 'Imports'}).getByRole('listitem').first();
    await expect(row).toContainText('3 files · 3 new');
    await expect(row).toContainText('Today · Example everyday account · 1 possible duplicate');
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

    await expectHomeOpensInPlace(page);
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

    await expect(files.sheet.getByRole('heading', {name: 'Statements imported'})).toBeVisible();
    await expect(
      files.sheet.getByText('Nothing new, 4 transactions already in Wisp'),
    ).toBeVisible();
    await expect(files.sheet.getByRole('term')).toHaveCount(0);
    await expect(files.sheet.getByRole('button', {name: /possible duplicate/})).toHaveCount(0);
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

    const gaps = files.sheet.getByRole('region', {name: 'No statement for some days'});
    await expect(gaps).toContainText(
      "Your statements don't cover these days, so their transactions aren't in Wisp. The balances before and after show what they add up to.",
    );
    await expect(gaps.getByRole('listitem')).toHaveText([
      `${withAmsterdamYear('2 – 10 Mar', 2026)}-€75.00 not in Wisp`,
    ]);
    await expect(files.sheet.getByText('2 transactions', {exact: true})).toBeVisible();
    const drawn = await gaps.evaluate((frame) => {
      const edge = frame.getBoundingClientRect();
      const around = [...frame.parentElement!.parentElement!.querySelectorAll('*')]
        .filter((part) => !frame.contains(part))
        .flatMap((part) => {
          const {top, bottom} = part.getBoundingClientRect();
          const {borderTopWidth, borderBottomWidth} = getComputedStyle(part);
          return [
            ...(parseFloat(borderTopWidth) > 0 ? [top] : []),
            ...(parseFloat(borderBottomWidth) > 0 ? [bottom] : []),
          ];
        });
      return {
        frame: getComputedStyle(frame).borderTopWidth,
        linesBeside: around.filter((y) => y > edge.top - 24 && y < edge.bottom + 24),
      };
    });
    expect(drawn).toEqual({frame: '1px', linesBeside: []});

    await gaps.getByRole('button', {name: 'Add a statement'}).click();
    await expect(gaps).toBeHidden();
    await expect(files.fileInput).toBeAttached();
  });
});
