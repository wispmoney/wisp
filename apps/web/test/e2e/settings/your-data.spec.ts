import type {Locator, Page, Route} from '@playwright/test';
import type {
  AiAllowance,
  BankTransactionReviewCounts,
  ErrorResponse,
  LatestDataExportResponse,
} from '@wisp/contracts';
import {readFile} from 'node:fs/promises';

import {HOME_REVIEW_COUNTS} from '../../data/home-history.data';
import {
  API_URL,
  APP_ORIGIN_HEADERS,
  expect,
  openQuickSearch,
  quickSearch,
  settingsDialog,
  sidebar,
  statementImport,
  test,
  transactionsMenu,
} from '../../fixtures';
import {
  FILE_IMPORT_OFF,
  TOO_MANY_REQUESTS,
  errorReply,
  fulfillError,
  fulfillJson,
  holdRequests,
  mockApi,
  mockFileImportOff,
  rateLimited,
} from '../../utils/api-mocks';
import {pastTheRetries} from '../../utils/clock';
import {chooseByKeyboard} from '../../utils/keyboard';
import {boxOf, setTextSize} from '../../utils/layout';
import {expectAskedAgain} from '../../utils/settings';
import {toasts} from '../../utils/toasts';
import {filterChip} from '../../utils/transaction-filters';

const PAYMENTS = [
  {name: 'Example Bakery', amount: '12.40', day: '2026-10-05'},
  {name: 'Example Garage', amount: '30.00', day: '2026-10-06'},
  {name: 'Example Bakery', amount: '8.10', day: '2026-10-08'},
];

function statement() {
  const entries = PAYMENTS.map(
    ({name, amount, day}, index) =>
      `<Ntry><Amt Ccy="EUR">${amount}</Amt><CdtDbtInd>DBIT</CdtDbtInd><Sts>BOOK</Sts>` +
      `<BookgDt><Dt>${day}</Dt></BookgDt><ValDt><Dt>${day}</Dt></ValDt>` +
      `<AcctSvcrRef>EXAMPLE${index}</AcctSvcrRef>` +
      `<BkTxCd><Domn><Cd>PMNT</Cd><Fmly><Cd>CCRD</Cd><SubFmlyCd>POSD</SubFmlyCd></Fmly></Domn></BkTxCd>` +
      `<AddtlNtryInf>${name}</AddtlNtryInf></Ntry>`,
  ).join('');
  return Buffer.from(
    `<?xml version="1.0" encoding="UTF-8"?>` +
      `<Document xmlns="urn:iso:std:iso:20022:tech:xsd:camt.053.001.02"><BkToCstmrStmt>` +
      `<GrpHdr><MsgId>EXAMPLE</MsgId><CreDtTm>2026-10-31T00:00:00</CreDtTm></GrpHdr>` +
      `<Stmt><Id>EXAMPLE-STMT</Id><Acct><Id><IBAN>NL91ABNA0417164300</IBAN></Id><Ccy>EUR</Ccy>` +
      `<Svcr><FinInstnId><BIC>ABNANL2A</BIC></FinInstnId></Svcr></Acct>${entries}</Stmt>` +
      `</BkToCstmrStmt></Document>`,
  );
}

const statementUpload = () => ({
  name: 'statement.xml',
  mimeType: 'application/xml',
  buffer: statement(),
});

async function importPayments(page: Page) {
  const response = await page.request.post(`${API_URL}/bank-imports`, {
    multipart: {files: statementUpload()},
    headers: APP_ORIGIN_HEADERS,
  });
  expect(response.status()).toBe(201);
}

const pageScrollsSideways = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);

test.describe('Your data', () => {
  test('Export this view in the menu downloads a CSV of the rows the filtered list shows, by keyboard at every width', async ({
    page,
    freshAccount: _account,
  }) => {
    await importPayments(page);
    const menu = transactionsMenu(page);
    for (const width of [320, 390, 1000, 1440]) {
      await page.setViewportSize({width, height: 900});
      await page.goto('/transactions?search=Bakery');
      const rows = page.getByRole('button', {name: /^Example Bakery /});
      await expect(rows).toHaveCount(2);
      await expect(page.getByRole('button', {name: /^Example Garage /})).toHaveCount(0);
      expect(await pageScrollsSideways(page)).toBe(false);

      const download = page.waitForEvent('download');
      await menu.open();
      await expect(
        page
          .getByRole('main')
          .getByRole('button', {name: /^Export/, includeHidden: true})
          .or(menu.exportView),
      ).toHaveCount(1);
      await page.keyboard.press('Escape');
      await chooseByKeyboard(menu, menu.exportView);
      const file = await download;
      await expect(menu.more).toBeFocused();
      expect(file.suggestedFilename()).toMatch(/^wisp-transactions-\d{4}-\d{2}-\d{2}\.csv$/);
      const lines = (await readFile(await file.path(), 'utf8')).trim().split(/\r\n/);
      expect(lines[0]).toBe(
        'Booking date,Value date,Transaction date,Account,Account IBAN,Currency,Amount,Status,Counterparty,Counterparty IBAN,Description,Category,Note,Tags',
      );
      expect(
        lines.slice(1).map((line) => line.split(',').slice(0, 1).concat(line.split(',')[6])),
      ).toEqual([
        ['2026-10-05', '-12.40'],
        ['2026-10-08', '-8.10'],
      ]);
      expect(lines.slice(1).every((line) => line.includes('"Example Bakery"'))).toBe(true);
    }
  });

  test('Export all data asks for the password, says why it is off while the file is prepared, and downloads it', async ({
    page,
    freshAccount: {password},
  }) => {
    await importPayments(page);
    await page.setViewportSize({width: 393, height: 852});
    await page.goto('/settings/data');

    const exported = page.getByRole('region', {name: 'Export', exact: true});
    const start = exported.getByRole('button', {name: 'Export all data'});
    const {exportState, exportWords} = settingsDialog(page);
    await expect(
      exportWords('A copy of everything in your account, to keep or to take elsewhere.'),
    ).toBeVisible();
    const {height} = await boxOf(exported);
    await start.click();
    const dialog = page.getByRole('dialog', {name: 'Export all data'});
    await dialog.getByLabel('Current password').fill('example-wrong-password');
    await dialog.getByRole('button', {name: 'Export', exact: true}).click();
    await expectAskedAgain(
      dialog.getByLabel('Current password'),
      'That password is wrong. Enter your current password.',
    );

    const release = await holdRequests(page, '**/data-exports/latest');
    await dialog.getByLabel('Current password').fill(password);
    await dialog.getByRole('button', {name: 'Export', exact: true}).click();
    try {
      await expect(dialog).toBeHidden();
      await expect(start).toBeDisabled();
      await expect(start).toHaveAccessibleDescription('Preparing your file…');
      await expect(start).toBeFocused();
      expect((await boxOf(exported)).height).toBe(height);
    } finally {
      release();
    }
    await expect(exportState).toHaveText('Your file is ready', {timeout: 15_000});
    await expect(start).toBeEnabled();
    expect((await boxOf(exported)).height).toBe(height);
    expect(await pageScrollsSideways(page)).toBe(false);

    const download = page.waitForEvent('download');
    await exported.getByRole('button', {name: 'Download'}).click();
    const file = await download;
    expect(file.suggestedFilename()).toMatch(/^wisp-data-\d{4}-\d{2}-\d{2}\.zip$/);
    expect((await readFile(await file.path())).subarray(0, 4).toString('hex')).toBe('504b0304');
  });

  test('an export opened again while it starts closes once it has started', async ({
    page,
    freshAccount: {password},
  }) => {
    await page.goto('/settings/data');
    const start = settingsDialog(page).root.getByRole('button', {name: 'Export all data'});
    const form = settingsDialog(page).form('Export all data');
    const release = await holdRequests(page, '**/data-exports', {method: 'POST'});
    await start.click();
    await form.getByLabel('Current password').fill(password);
    await form.getByRole('button', {name: 'Export', exact: true}).click();
    try {
      await settingsDialog(page).closeForm.click();
      await expect(form).toBeHidden();
      await start.click();
      await expect(form.getByRole('button', {name: 'Starting export…'})).toBeDisabled();
    } finally {
      release();
    }
    await expect(form).toBeHidden();
    await expect(page).toHaveURL(/\/settings\/data$/);
  });

  test('exporting and deleting say offline what the connection is for', async ({
    page,
    context,
    freshAccount: _account,
  }) => {
    await page.goto('/settings/data');
    for (const {name, off, said} of [
      {
        name: 'Export all data',
        off: 'Offline · Connect to export',
        said: "You're offline. Connect to the internet to export your data.",
      },
      {
        name: 'Delete Wisp account',
        off: 'Offline · Connect to delete',
        said: "You're offline. Connect to the internet to delete your Wisp account.",
      },
    ]) {
      await settingsDialog(page).root.getByRole('button', {name, exact: true}).click();
      const form = settingsDialog(page).form(name);
      await context.setOffline(true);
      await expect(form.getByRole('button', {name: off})).toBeDisabled();
      await expect(form.getByRole('status').filter({hasText: /./})).toHaveText(said);
      await page.keyboard.press('Escape');
      await expect(form).toBeHidden();
      await context.setOffline(false);
    }
  });

  test('an export that fails to load or to download says so, and both can be tried again', async ({
    page,
    freshAccount: _account,
  }) => {
    const {root, exportWords, exportState} = settingsDialog(page);
    await errorReply(page, '**/data-exports/latest');
    await page.goto('/settings/data');
    await expect(exportWords(/^Couldn't load your export/)).toBeVisible({timeout: 15_000});
    await page.unroute('**/data-exports/latest');
    await mockApi<LatestDataExportResponse>(page, `${API_URL}/data-exports/latest`, {
      export: {
        id: '00000000-0000-4000-8000-0000000000e2',
        status: 'ready',
        createdAt: '2026-10-05T10:00:00.000Z',
        expiresAt: '2026-10-06T10:00:00.000Z',
      },
    });
    await root
      .getByRole('region', {name: 'Export', exact: true})
      .getByRole('button', {name: 'Try again'})
      .click();
    await expect(exportState).toHaveText('Your file is ready');

    await errorReply(page, '**/data-exports/*/file');
    const download = root.getByRole('button', {name: 'Download', exact: true});
    await download.click();
    await expect(toasts(page)).toHaveText("Couldn't download the file. Try again.");
    await expect(download).toBeEnabled();
  });

  const tryAgain = (imports: Locator) => imports.getByRole('button', {name: 'Try again'}).click();
  const serverError = {
    why: 'an error',
    offline: false,
    fail: (route: Route) => fulfillError(route, 500),
    recover: tryAgain,
  };
  const refusal = {
    why: 'too many requests',
    offline: false,
    fail: (route: Route) => fulfillJson<ErrorResponse>(route, TOO_MANY_REQUESTS, 429),
    recover: tryAgain,
  };
  const offline = {
    why: 'a lost connection',
    offline: true,
    fail: (route: Route) => route.abort('internetdisconnected'),
    recover: (imports: Locator) => imports.page().context().setOffline(false),
  };
  for (const {width, text, cause} of [
    {width: 320, text: '100%', cause: serverError},
    {width: 390, text: '100%', cause: serverError},
    {width: 1440, text: '100%', cause: serverError},
    {width: 390, text: '100%', cause: refusal},
    {width: 390, text: '150%', cause: refusal},
    {width: 1280, text: '100%', cause: refusal},
    {width: 390, text: '100%', cause: offline},
    {width: 1280, text: '100%', cause: offline},
  ])
    test(`at ${width}px and ${text} text, Delete Wisp account keeps its place while the export and the imports load, when ${cause.why} means they cannot load, and once the imports are in`, async ({
      page,
      context,
      freshAccount: _account,
    }) => {
      test.setTimeout(30_000);
      await page.setViewportSize({width, height: 844});
      await setTextSize(page, text);
      await importPayments(page);
      const {root} = settingsDialog(page);
      const remove = root.getByRole('button', {name: 'Delete Wisp account'});
      const imports = root.getByRole('region', {name: 'Imports', exact: true});
      const reads = [`${API_URL}/data-exports/latest`, `${API_URL}/bank-imports`];
      const releases = await Promise.all(
        reads.map((url) => holdRequests(page, url, {then: cause.fail})),
      );
      await page.goto('/settings/data');
      await expect(imports.getByText('Loading imports')).toBeAttached();
      const place = await boxOf(remove);
      await context.setOffline(cause.offline);
      releases.forEach((release) => release());
      await expect(imports.getByRole('alert')).toContainText("Couldn't load your imports", {
        timeout: 15_000,
      });
      await expect(root.getByRole('alert')).toHaveCount(2);
      expect(await boxOf(remove), 'failed').toEqual(place);

      for (const url of reads) await page.unroute(url);
      await cause.recover(imports);
      await expect(imports.getByRole('listitem')).toHaveCount(1);
      expect(await boxOf(remove), 'loaded').toEqual(place);
    });

  test('"imports" finds Your data when too many requests or a lost connection keep the imports away, and the page says so', async ({
    page,
    context,
    freshAccount: _account,
  }) => {
    const {field, pages} = quickSearch(page);
    const imports = page.getByRole('region', {name: 'Imports', exact: true});
    const openImports = async () => {
      await field.fill('imports');
      await expect(pages.getByRole('link')).toHaveText(/Your data/);
      await pages.getByRole('link').click();
      await expect(imports.getByRole('alert')).toContainText("Couldn't load your imports");
    };
    const release = await holdRequests(page, `${API_URL}/bank-imports`, {
      then: (route) => route.abort('internetdisconnected'),
    });
    try {
      await page.goto('/settings/data');
      await expect(imports.getByText('Loading imports')).toBeAttached();
      await sidebar(page).navigation.getByRole('link', {name: 'Home'}).click();
      await openQuickSearch(page);
      await context.setOffline(true);
    } finally {
      release();
    }
    await openImports();
    await context.setOffline(false);

    await page.unroute(`${API_URL}/bank-imports`);
    await rateLimited(page, `${API_URL}/bank-imports`);
    const answered = page.waitForResponse(`${API_URL}/bank-imports`);
    await page.goto('/');
    await answered;
    await openQuickSearch(page);
    await openImports();
  });

  test('after too many requests for the imports, Add a statement still reads a file', async ({
    page,
    freshAccount: _account,
  }) => {
    await rateLimited(page, `${API_URL}/bank-imports`);
    await page.goto('/settings/data');
    const imports = page.getByRole('region', {name: 'Imports', exact: true});
    await expect(imports.getByRole('alert')).toContainText("Couldn't load your imports");
    await imports.getByRole('button', {name: 'Add a statement'}).click();
    const files = statementImport(page);
    await files.sheet.getByRole('option', {name: 'Another bank'}).click();
    await files.fileInput.setInputFiles(statementUpload());
    await expect(files.checkHeading).toBeVisible();
  });

  test('with file import switched off, Imports stays away while Wisp asks again and offline', async ({
    page,
    context,
    freshAccount: _account,
  }) => {
    const {root} = settingsDialog(page);
    const remove = root.getByRole('button', {name: 'Delete Wisp account'});
    const imports = root.getByRole('region', {name: 'Imports', exact: true});
    const {navigation} = sidebar(page);
    const comeBack = async () => {
      await navigation.getByRole('link', {name: 'Home'}).click();
      await expect(remove).toHaveCount(0);
      await page.goBack();
      await expect(remove).toBeVisible();
    };
    await mockFileImportOff(page, API_URL);
    await page.goto('/settings/data');
    await expect(remove).toBeVisible();
    await expect(imports).toHaveCount(0);
    const place = await boxOf(remove);

    const release = await holdRequests(page, `${API_URL}/bank-imports`, {
      then: (route) => fulfillJson<ErrorResponse>(route, FILE_IMPORT_OFF, 404),
    });
    try {
      const asked = page.waitForRequest(`${API_URL}/bank-imports`);
      await comeBack();
      await asked;
      await expect(imports).toHaveCount(0);
      expect(await boxOf(remove)).toEqual(place);
    } finally {
      release();
    }
    await context.setOffline(true);
    await comeBack();
    await expect(imports).toHaveCount(0);
  });

  test('an export that could not be prepared says so and can be started again', async ({
    page,
    freshAccount: _account,
  }) => {
    await mockApi<LatestDataExportResponse>(page, `${API_URL}/data-exports/latest`, {
      export: {
        id: '00000000-0000-4000-8000-0000000000e1',
        status: 'failed',
        createdAt: '2026-10-05T10:00:00.000Z',
        expiresAt: null,
      },
    });
    await page.goto('/settings/data');
    const exported = page.getByRole('region', {name: 'Export', exact: true});
    await expect(settingsDialog(page).exportState).toHaveText(
      "Couldn't prepare your file. Export your data again.",
    );
    await expect(exported.getByRole('button', {name: 'Export all data'})).toBeEnabled();
  });

  const belowAiSwitch = async (page: Page) =>
    page
      .getByRole('switch', {name: /Categorize with AI/})
      .evaluate(
        (above, below) =>
          Math.round(below.getBoundingClientRect().y - above.getBoundingClientRect().y),
        await page.getByRole('radio', {name: 'Dark'}).elementHandle(),
      );

  test('the AI categorization switch shows the AI allowance under it while on, turns off at once with nothing below it moving, and the choice stays after a reload', async ({
    page,
    freshAccount: _account,
  }) => {
    await page.setViewportSize({width: 393, height: 852});
    // apps/web/docs/env-boundaries.md, "E2E stack": AI categorization is off.
    await mockApi<BankTransactionReviewCounts>(page, '**/bank-transactions/review-counts', {
      ...HOME_REVIEW_COUNTS,
      waiting: 987_654,
      waitingUntil: '2026-12-05',
      waitingLast: '2027-01-13',
    });
    await mockApi<AiAllowance>(page, '**/accounts/me/ai-allowance', {
      left: 987_654,
      max: 1_000_000,
      dailyRefill: 25_000,
    });
    await page.goto('/settings/preferences');
    const aiSwitch = page.getByRole('switch', {name: /Categorize with AI/});
    await expect(aiSwitch).toBeChecked();
    const settings = settingsDialog(page).root;
    await expect(aiSwitch).toHaveAccessibleDescription(
      'The AI chooses a category for new transactions.',
    );
    await expect(
      settings.getByText(
        'The AI can categorize 987,654 more. Every day 25,000 are added, up to 1,000,000. 987,654 waiting',
        {exact: true},
      ),
    ).toBeVisible();
    const inEveryView = async () => {
      const below: number[] = [];
      for (const size of [
        {width: 1480, height: 682},
        {width: 600, height: 844},
        {width: 390, height: 844},
      ]) {
        await page.setViewportSize(size);
        await expect(aiSwitch).toBeInViewport({ratio: 1});
        below.push(await belowAiSwitch(page));
      }
      return below;
    };
    const whileOn = await inEveryView();
    const heightOn = (await boxOf(aiSwitch)).height;
    await settings.getByRole('link', {name: '987,654 waiting'}).click();
    await expect(page).toHaveURL(/\/transactions\?waiting=true/);
    await expect(filterChip(page, 'Waiting')).toBeVisible();
    await page.goBack();

    const save = await holdRequests(page, `${API_URL}/accounts/me`, {method: 'PATCH'});
    try {
      await settings.getByText('Categorize with AI', {exact: true}).click();
      await expect(aiSwitch).not.toBeChecked();
      await expect(aiSwitch).toHaveAccessibleDescription('Saving…');
      expect(await belowAiSwitch(page)).toBe(whileOn[2]);
      expect((await boxOf(aiSwitch)).height).toBe(heightOn);
    } finally {
      save();
    }
    await expect(aiSwitch).toHaveAccessibleDescription(
      'Off. New transactions stay uncategorized until you choose their category.',
    );
    await expect(settings.getByRole('link', {name: /waiting$/})).toHaveCount(0);
    expect(await inEveryView()).toEqual(whileOn);
    expect((await boxOf(aiSwitch)).height).toBeGreaterThan(heightOn);
    expect(await pageScrollsSideways(page)).toBe(false);

    await page.reload();
    await expect(page.getByRole('switch', {name: /Categorize with AI/})).not.toBeChecked();
    await expect.poll(() => belowAiSwitch(page)).toBe(whileOn[2]);
    await page.getByRole('switch', {name: /Categorize with AI/}).click();
    await expect(page.getByRole('switch', {name: /Categorize with AI/})).toBeChecked();
  });

  test('a failed change of the AI categorization switch goes back and says so, offline it says why it is off, and nothing under the allowance moves while the switch saves or the allowance loads, fails and is loaded again', async ({
    page,
    freshAccount: _account,
  }) => {
    const ALLOWANCE = `${API_URL}/accounts/me/ai-allowance`;
    const FULL = 'The AI can categorize 20,000 more. Once you use some, 100 are added every day.';
    await mockApi<BankTransactionReviewCounts>(page, '**/bank-transactions/review-counts', {
      ...HOME_REVIEW_COUNTS,
      waiting: 2000,
    });
    await page.setViewportSize({width: 320, height: 852});
    await setTextSize(page, '150%');
    await page.goto('/settings/preferences');
    const settings = settingsDialog(page).root;
    const aiSwitch = page.getByRole('switch', {name: /Categorize with AI/});
    const waiting = settings.getByRole('link', {name: '2,000 waiting'});
    await expect(settings).toContainText(FULL);
    await expect(waiting).toBeVisible();
    for (const width of [500, 480, 460, 440, 420, 320]) {
      await page.setViewportSize({width, height: 852});
      expect(await waiting.evaluate((link) => link.getClientRects().length)).toBe(1);
    }
    const loaded = await belowAiSwitch(page);
    const refuse = await holdRequests(page, `${API_URL}/accounts/me`, {
      method: 'PATCH',
      then: (route) => fulfillError(route, 500),
    });
    try {
      await aiSwitch.click();
      await expect(aiSwitch).toHaveAccessibleDescription('Saving…');
      await expect(settings).toContainText(FULL);
      expect(await belowAiSwitch(page)).toBe(loaded);
    } finally {
      refuse();
    }
    await expect(settings.getByRole('alert').filter({hasText: /./})).toHaveText(
      "Couldn't save the setting. Try again.",
    );
    await expect(aiSwitch).toBeChecked();
    expect(await belowAiSwitch(page)).toBe(loaded);
    await page.context().setOffline(true);
    await expect(aiSwitch).toBeDisabled();
    await expect(settings).toContainText(/Offline\s· Connect to save/);
    expect(await belowAiSwitch(page)).toBe(loaded);
    await page.context().setOffline(false);
    await expect(aiSwitch).toBeEnabled();

    const release = await holdRequests(page, ALLOWANCE, {
      then: (route) => fulfillError(route, 500),
    });
    const releaseCounts = await holdRequests(page, '**/bank-transactions/review-counts');
    try {
      await page.evaluate(() => localStorage.clear());
      await page.clock.install({time: Date.now() + 25 * 60 * 60 * 1000});
      await page.reload();
      await expect(settings.getByText('Loading your AI allowance')).toHaveCount(1);
      expect(await belowAiSwitch(page)).toBe(loaded);
    } finally {
      release();
      releaseCounts();
    }
    await pastTheRetries(page, settings.getByText("Couldn't load your AI allowance"));
    await expect(waiting).toBeVisible();
    expect(await belowAiSwitch(page)).toBe(loaded);
    await mockApi<AiAllowance>(page, ALLOWANCE, {left: 18_250, max: 20_000, dailyRefill: 100});
    await settings.getByRole('button', {name: 'Try again'}).click();
    await expect(settings).toContainText(
      'The AI can categorize 18,250 more. Every day 100 are added, up to 20,000.',
    );
    expect(await belowAiSwitch(page)).toBe(loaded);
  });
});
