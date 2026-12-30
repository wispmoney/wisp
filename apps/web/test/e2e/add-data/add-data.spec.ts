import type {Locator, Page} from '@playwright/test';
import type {BankImportLayoutProposal, TestBankDataRequest} from '@wisp/contracts';

import {MOCK_CONNECTION} from '../../data/bank-connection.data';
import {fileRow} from '../../data/bank-import-file-row.data';
import {layoutProposal} from '../../data/bank-import-layout-proposal.data';
import {
  API_URL,
  accountsPage,
  addDataPage,
  createVerifiedAccount,
  duplicates,
  expect,
  home,
  loginForm,
  sidebar,
  statementImport,
  test,
} from '../../fixtures';
import {
  errorReply,
  fulfillJson,
  holdRequests,
  mockBankConnections,
  mockFileImportOff,
} from '../../utils/api-mocks';
import {nextFrames} from '../../utils/bank-refresh';
import {CHECKING, created, importSummary, mockFileImport, refused} from '../../utils/file-import';
import {
  HOME_INDICATOR,
  animationsSettled,
  atLargeText,
  boxOf,
  expectLoaded,
  setBottomInset,
} from '../../utils/layout';
import {
  browserMovesPages,
  countDoubleMoves,
  recordPageMoves,
  recordStepMoves,
} from '../../utils/page-moves';
import {importStatements, statementFile} from '../../utils/statement-files';
import {watchSteps} from '../../utils/steps';
import {toasts} from '../../utils/toasts';
import {authenticatorCode, turnOnThroughApi} from '../../utils/two-factor';

const STATEMENT = [
  '<?xml version="1.0" encoding="UTF-8"?>',
  '<Document xmlns="urn:iso:std:iso:20022:tech:xsd:camt.053.001.02"><BkToCstmrStmt>',
  '<GrpHdr><MsgId>EXAMPLE</MsgId><CreDtTm>2026-03-11T00:00:00</CreDtTm></GrpHdr>',
  '<Stmt><Id>EXAMPLE-STMT</Id><Acct><Id><IBAN>NL91ABNA0417164300</IBAN></Id><Ccy>EUR</Ccy>',
  '<Svcr><FinInstnId><BIC>ABNANL2A</BIC></FinInstnId></Svcr></Acct>',
  ...[
    ['12.50', 'DBIT', '2026-03-02', 'Example Shop'],
    ['2500.00', 'CRDT', '2026-03-04', 'Example Employer'],
    ['4.20', 'DBIT', '2026-03-10', 'Example Cafe'],
  ].map(
    ([amount, indicator, day, info]) =>
      `<Ntry><Amt Ccy="EUR">${amount}</Amt><CdtDbtInd>${indicator}</CdtDbtInd><Sts>BOOK</Sts>` +
      `<BookgDt><Dt>${day}</Dt></BookgDt><ValDt><Dt>${day}</Dt></ValDt>` +
      `<BkTxCd><Domn><Cd>PMNT</Cd><Fmly><Cd>CCRD</Cd><SubFmlyCd>POSD</SubFmlyCd></Fmly></Domn></BkTxCd>` +
      `<AddtlNtryInf>${info}</AddtlNtryInf></Ntry>`,
  ),
  '</Stmt></BkToCstmrStmt></Document>',
].join('');

const ONE_TRANSACTION: TestBankDataRequest = {
  accounts: [{transactions: [{amount: '-4.00', bookingDate: '2026-09-01'}]}],
};

async function withImportOn(page: Page, load: () => Promise<unknown>) {
  const importList = page.waitForResponse(
    (response) => new URL(response.url()).pathname === '/bank-imports' && response.ok(),
  );
  await load();
  await importList;
}

const openWithImportOn = (page: Page, path: string) => withImportOn(page, () => page.goto(path));

const LOST = "Choose your file again. The page reloaded, and chosen files aren't kept.";
const PHONES = [
  {width: 320, height: 568},
  {width: 390, height: 844},
  {width: 320, height: 700},
];
const PICKER = 'Find your bank';

async function chooseTwoFiles(page: Page) {
  const files = statementImport(page);
  await files.open();
  await files.fileInput.setInputFiles([
    statementFile('first.xml', STATEMENT),
    statementFile('second.xml', STATEMENT),
  ]);
  await expect(files.checkHeading).toBeFocused();
  return files;
}

async function openOldImport(page: Page) {
  const {root, heading} = addDataPage(page);
  await sidebar(page).addData.click();
  await root.getByRole('button', {name: 'Import history'}).click();
  await root.getByRole('button', {name: /3 new/}).click();
  await expect(heading('Statement imported')).toBeFocused();
}

async function backToStart(page: Page) {
  const {heading, start} = addDataPage(page);
  await page.goBack();
  await expect(heading('Import history')).toBeFocused();
  await page.goBack();
  await expect(start).toBeFocused();
}

async function goToAccountsWithNothingOpen(page: Page) {
  await home(page).arrived();
  await expectLoaded(page);
  await sidebar(page).link('Accounts').click();
  await expect(page.getByRole('heading', {name: 'Accounts', level: 1})).toBeVisible();
  await expectLoaded(page);
  await expect(addDataPage(page).root).toHaveCount(0);
}

test.describe('Add data', () => {
  // Playwright: page.route misses requests a service worker answers.
  test.use({timezoneId: 'Europe/Amsterdam', serviceWorkers: 'block'});

  test('a statement dropped on Accounts while Add data loads is imported there, and its button leads back to Accounts', async ({
    page,
    freshAccount: _account,
  }) => {
    await page.setViewportSize({width: 1440, height: 900});
    await openWithImportOn(page, '/accounts');
    await expect(page.getByRole('heading', {name: 'Accounts', level: 1})).toBeVisible();
    const release = await holdRequests(page, '**/assets/add-data-steps-*.js', {
      then: (route) => route.continue(),
    });

    const files = statementImport(page);
    const sheet = addDataPage(page).root;
    try {
      await files.drop(page.getByRole('main'), [
        {name: 'example-statement.xml', content: STATEMENT},
      ]);
      await expect.poll(() => release.held.length).toBeGreaterThan(0);
      await expect(sheet).toHaveCount(0);
      await page.getByRole('button', {name: 'Add a statement'}).click();
    } finally {
      release();
    }
    await expect(files.checkHeading).toBeVisible();
    await files.confirm();
    await expect(sheet.getByRole('heading', {name: 'Statement imported'})).toBeVisible();
    await expect(sheet.getByText(/^3\stransactions/)).toBeVisible();
    await sheet.getByRole('button', {name: 'Back to Accounts'}).click();
    await expect(sheet).toBeHidden();
    await expect(page).toHaveURL(/\/accounts$/);
  });

  test("an imported statement's account shows on Accounts as imported up to its last day", async ({
    page,
    freshAccount: _account,
  }) => {
    await importStatements(page.request, [statementFile('example-statement.xml', STATEMENT)]);
    await page.setViewportSize({width: 1440, height: 900});
    await page.goto('/transactions');
    await sidebar(page).link('Accounts').click();
    const accounts = accountsPage(page);
    await expect(accounts.accounts).toHaveCount(1);
    await expect(accounts.accounts).toContainText('Imported');
    await expect(accounts.main.getByText(/^Nothing after 10\sMar/)).toBeVisible();
    await expect(accounts.main.getByRole('button', {name: 'Add a newer statement'})).toBeVisible();
  });

  test("an imported statement's import shows in Settings › Data with what it added", async ({
    page,
    freshAccount: _account,
  }) => {
    await importStatements(page.request, [statementFile('example-statement.xml', STATEMENT)]);
    await page.goto('/settings/data');
    await expect(
      page.getByRole('region', {name: 'Imports'}).getByRole('button', {name: /3 new/}),
    ).toBeVisible();
  });

  test('after a reload asks for the chosen file again and says why, then Back and Accounts lead out through the steps', async ({
    page,
    freshAccount: _account,
  }) => {
    await openWithImportOn(page, '/accounts');
    const files = statementImport(page);
    const {root, heading, back} = addDataPage(page);
    await files.open();
    await files.fileInput.setInputFiles([statementFile('statement.xml', STATEMENT)]);
    await expect(heading('Check before you import')).toBeFocused();
    await expect(page).toHaveURL(/step=check/);
    await page.goBack();
    await expect(heading('Get your file from your bank')).toBeFocused();
    await expect(files.chosenFiles).toHaveCount(1);
    await page.goForward();
    await expect(heading('Check before you import')).toBeFocused();

    await page.reload();
    await expect(heading('Get your file from your bank')).toBeVisible();
    await expect(root.getByRole('status').filter({hasText: LOST})).toBeVisible();
    await expect(page).toHaveURL(/step=file/);
    await back.click();
    await expect(heading(PICKER)).toBeFocused();
    await page.reload();
    await expect(heading(PICKER)).toBeFocused();
    await addDataPage(page).leave();
    await expect(page).toHaveURL(/\/accounts$/);
  });

  test('an import from an address opened by itself runs on after leaving for Home, and says there when it is done', async ({
    page,
    freshAccount: _account,
  }) => {
    await openWithImportOn(page, '/add-data?step=file');
    const files = statementImport(page);
    await files.fileInput.setInputFiles([statementFile('statement.xml', STATEMENT)]);
    await expect(files.checkHeading).toBeFocused();
    const release = await holdRequests(page, `${API_URL}/bank-imports`, {method: 'POST'});
    try {
      await files.confirm();
      await expect(files.importing).toBeVisible();
      await files.leave();
      await expect(page).toHaveURL('/');
    } finally {
      release();
    }
    await expect(page.getByText('Statement imported')).toBeVisible();
  });

  test('an old import opened from Import history leaves a file waiting to be checked as it was, typed name included', async ({
    page,
    freshAccount: _account,
  }) => {
    await importStatements(page.request, [statementFile('example-statement.xml', STATEMENT)]);
    await openWithImportOn(page, '/accounts');
    const files = await chooseTwoFiles(page);
    const {root, heading, goesOn} = addDataPage(page);
    const name = files.foundAccounts.getByRole('textbox');
    await name.fill('Example household account');
    await files.leave();
    await openOldImport(page);
    await backToStart(page);
    await expect(goesOn).toHaveText('Continue: 2 filesCheck before you import');
    await goesOn.click();
    await expect(files.checkHeading).toBeFocused();
    await expect(name).toHaveValue('Example household account');
    await root.getByRole('button', {name: /^Import /}).click();
    await expect(heading('Statements imported')).toBeFocused();
  });

  test('an old import opened from Import history stays open while the one uploading runs on, which says when it is done', async ({
    page,
    freshAccount: _account,
  }) => {
    await importStatements(page.request, [statementFile('example-statement.xml', STATEMENT)]);
    await openWithImportOn(page, '/accounts');
    const files = await chooseTwoFiles(page);
    const {root, heading, goesOn} = addDataPage(page);
    const release = await holdRequests(page, `${API_URL}/bank-imports`, {method: 'POST'});
    try {
      await root.getByRole('button', {name: /^Import /}).click();
      await expect(files.importing).toBeVisible();
      await files.leave();
      await openOldImport(page);
      await backToStart(page);
      await expect(goesOn).toHaveText('Continue: 2 filesImporting…');
      await page.goForward();
      await page.goForward();
      await expect(heading('Statement imported')).toBeFocused();
    } finally {
      release();
    }
    const said = toasts(page).filter({hasText: 'Statements imported'});
    await expect(said).toBeVisible();
    await expect(heading('Statement imported')).toBeVisible();
    for (const size of PHONES) {
      await page.setViewportSize(size);
      await nextFrames(page);
      await animationsSettled(root);
      const [box, button] = await Promise.all([boxOf(said), boxOf(files.done)]);
      const gap = button.y - (box.y + box.height);
      expect(gap).toBeGreaterThanOrEqual(0);
      expect(gap).toBeLessThan(40);
    }
    expect(release.held).toHaveLength(1);
  });

  test('on a phone with a home indicator, a notice stands above its area while no button is pinned', async ({
    page,
    browserName,
    bankData,
  }) => {
    await bankData({bankName: 'Example Bank', accounts: [{name: 'Example Checking'}]});
    test.skip(browserName !== 'chromium', "Only Chromium's DevTools protocol sets a safe area.");
    await openWithImportOn(page, '/accounts');
    const files = await chooseTwoFiles(page);
    const {root, start} = addDataPage(page);
    const release = await holdRequests(page, `${API_URL}/bank-imports`, {method: 'POST'});
    try {
      await root.getByRole('button', {name: /^Import /}).click();
      await expect(files.importing).toBeVisible();
      await files.leave();
      await sidebar(page).addData.click();
      await expect(start).toBeFocused();
      await page.setViewportSize({width: 320, height: 480});
      await setBottomInset(page, HOME_INDICATOR);
      await atLargeText(page, async () => {
        release();
        const said = toasts(page).filter({hasText: 'Statements imported'});
        await expect(said).toBeVisible();
        await animationsSettled(said);
        await expect(
          root.getByRole('button', {name: 'What happens with your data'}),
        ).not.toBeInViewport();
        const {y, height} = await boxOf(said);
        expect(480 - (y + height)).toBeCloseTo(HOME_INDICATOR + 8, 0);
      });
    } finally {
      release();
    }
  });

  test('"What happens with your data" stays open when the window becomes narrower and wider than 1000 px, and is closed after leaving Add data', async ({
    page,
    bankData,
  }) => {
    await bankData({bankName: 'Example Bank', accounts: [{name: 'Example Checking'}]});
    await page.setViewportSize({width: 1100, height: 800});
    const moves = await recordPageMoves(page);
    await page.goto('/accounts');
    await expectLoaded(page);
    await sidebar(page).addData.click();
    const name = 'What happens with your data';
    const {root} = addDataPage(page);
    await expect(root).toBeVisible();
    expect(await moves()).toEqual(['from the right']);
    await root.getByRole('button', {name}).click();
    const words = page.getByRole('dialog', {name});
    await expect(words).toBeVisible();
    for (const width of [800, 1100]) {
      await page.setViewportSize({width, height: 800});
      await nextFrames(page);
      await expect(words).toBeVisible();
    }
    await page.keyboard.press('Escape');
    await expect(words).toBeHidden();
    await expect(root.getByRole('button', {name})).toBeFocused();

    await root.getByRole('button', {name}).click();
    await expect(words).toBeVisible();
    await page.goBack();
    await expect(root).toBeHidden();
    expect(await moves()).toEqual(['from the left']);
    await sidebar(page).addData.click();
    await expect(root.getByRole('button', {name})).toBeVisible();
    await nextFrames(page);
    await expect(words).toBeHidden();
  });

  test('a step moves in once, not when the browser moved it back itself, and Forward to an import deleted since then opens the start of Add data, which moves in once too', async ({
    page,
    freshAccount: _account,
  }) => {
    await page.setViewportSize({width: 1440, height: 900});
    const summary = importSummary();
    await mockBankConnections(page, [MOCK_CONNECTION]);
    await mockFileImport(page, {imports: [summary]});
    const stepMoves = await recordStepMoves(page);
    await page.goto('/accounts');
    await sidebar(page).addData.click();
    const {root, heading} = addDataPage(page);
    const imported = root.getByRole('button', {name: /212 new/});
    await root.getByRole('button', {name: 'Import history'}).click();
    await imported.click();
    await expect(root.getByRole('button', {name: 'Delete import'})).toBeVisible();
    await nextFrames(page);
    expect(await stepMoves()).toEqual(['from the right', 'from the right']);
    await browserMovesPages(page, true);
    await page.goBack();
    await expect(imported).toBeVisible();
    await nextFrames(page);
    expect(await stepMoves()).toEqual([]);
    await browserMovesPages(page, false);
    await imported.click();
    await expect(root.getByRole('button', {name: 'Delete import'})).toBeVisible();
    await nextFrames(page);
    expect(await stepMoves()).toEqual(['from the right']);
    const steps = await page.evaluate(() => {
      const {__TSR_index: index} = history.state as {__TSR_index: number};
      history.go(-index);
      return index;
    });
    await expect(page).toHaveURL(/\/accounts$/);

    await mockFileImport(page, {imports: []});
    const doubleMoves = await countDoubleMoves(page);
    await page.reload();
    await expect(sidebar(page).addData).toBeVisible();
    await expectLoaded(page);
    await page.evaluate((count) => history.go(count), steps);
    await expect(heading('Add data')).toBeVisible();
    await nextFrames(page);
    expect(await doubleMoves()).toBe(0);
  });

  test('a file dropped on another page stays open when an import still being removed is gone', async ({
    page,
    freshAccount: _account,
  }) => {
    await page.setViewportSize({width: 1440, height: 900});
    await mockBankConnections(page, [MOCK_CONNECTION]);
    await mockFileImport(page, {
      imports: [importSummary()],
      uploads: [created(importSummary({filesCount: 1}))],
    });
    await page.goto('/accounts');
    await sidebar(page).addData.click();
    const {root, heading} = addDataPage(page);
    await root.getByRole('button', {name: 'Import history'}).click();
    await root.getByRole('button', {name: /212 new/}).click();
    await root.getByRole('button', {name: 'Delete import'}).click();
    await expect(heading('Delete this import?')).toBeVisible();
    const release = await holdRequests(page, `${API_URL}/bank-imports/*`, {method: 'DELETE'});
    try {
      await root.getByRole('button', {name: 'Delete import'}).click();
      await expect.poll(() => release.held.length).toBe(1);
      await addDataPage(page).leave();
      await expect(page).toHaveURL(/\/accounts$/);
      await expectLoaded(page);
      await statementImport(page).drop(page.getByRole('main'), [
        {name: 'example-statement.xml', content: STATEMENT},
      ]);
      await expect(heading('Check before you import')).toBeVisible();
    } finally {
      release();
    }
    await expect(toasts(page).filter({hasText: 'Import deleted'})).toBeVisible();
    await nextFrames(page);
    await expect(heading('Check before you import')).toBeVisible();
  });

  for (const answers of ['before', 'after'] as const)
    test(`a file dropped on another page opens and stays, with answers about duplicates saved ${answers} the drop`, async ({
      page,
      freshAccount: _account,
    }) => {
      await page.setViewportSize({width: 1440, height: 900});
      await mockBankConnections(page, [MOCK_CONNECTION]);
      const summary = importSummary({rowsDoubtful: 1});
      await mockFileImport(page, {
        imports: [summary],
        doubtfulRows: [
          {
            id: '00000000-0000-4000-8000-000000000801',
            bankAccountId: CHECKING.id,
            row: fileRow({date: '2026-10-01', amount: '-12.50', description: 'Example Shop'}),
            candidates: [],
            importedTransactionId: null,
          },
        ],
        uploads: [created(importSummary({filesCount: 1}))],
      });
      await page.goto('/accounts');
      await sidebar(page).addData.click();
      const {root, heading} = addDataPage(page);
      await root.getByRole('button', {name: 'Import history'}).click();
      await root.getByRole('button', {name: /212 new/}).click();
      await root.getByRole('button', {name: /^1 possible duplicates?/}).click();
      await duplicates(page).separate.click();
      const release = await holdRequests(page, `${API_URL}/bank-imports/*/doubtful-rows/*/resolve`);
      const answered = page.waitForResponse((response) => response.url().endsWith('/resolve'));
      const reply = async () => {
        release();
        await (await answered).finished();
        await nextFrames(page);
      };
      const drop = async () => {
        await statementImport(page).drop(page.getByRole('main'), [
          {name: 'example-statement.xml', content: STATEMENT},
        ]);
        await expect(heading('Check before you import')).toBeVisible();
      };
      try {
        await duplicates(page).save.click();
        await expect.poll(() => release.held.length).toBe(1);
        await addDataPage(page).leave();
        await expect(page).toHaveURL(/\/accounts$/);
        await expectLoaded(page);
        for (const act of {before: [reply, drop], after: [drop, reply]}[answers]) await act();
      } finally {
        release();
      }
      await expect(heading('Check before you import')).toBeVisible();
      await expect(page).toHaveURL(/step=check/);
    });

  for (const width of [390, 1440])
    test.describe(`at ${width}px, a next step comes in from the right and an earlier one from the left`, () => {
      test.use({viewport: {width, height: 900}});

      const statement = () => [statementFile('example-statement.xml', STATEMENT)];
      const settled = async (root: Locator, step: Locator) => {
        await expect(step).toBeVisible();
        await animationsSettled(root);
      };

      test("with Back and with the browser's own buttons", async ({page, bankData}) => {
        await bankData({bankName: 'Example Bank', accounts: [{name: 'Example Checking'}]});
        await openWithImportOn(page, '/accounts');
        await sidebar(page).addData.click();
        const {root, start, heading, back, importStatements} = addDataPage(page);
        await expect(start).toBeFocused();
        const seen = await watchSteps(root);
        await importStatements.click();
        await settled(root, heading(PICKER));
        await root.getByRole('option', {name: 'Another bank'}).click();
        await settled(root, heading('Get your file from your bank'));
        await back.click();
        await settled(root, heading(PICKER));
        await page.goBack();
        await settled(root, start);
        await page.goForward();
        await settled(root, heading(PICKER));
        await page.goForward();
        await settled(root, heading('Get your file from your bank'));
        expect(await seen()).toEqual({
          from: ['right', 'right', 'left', 'left', 'right', 'right'],
          most: 1,
        });
      });

      test('on to the check, back to the file and back from a failed import', async ({
        page,
        freshAccount: _account,
      }) => {
        await openWithImportOn(page, '/add-data?step=file');
        const {root, heading, back} = addDataPage(page);
        const {fileInput} = statementImport(page);
        await settled(root, heading('Add your file'));
        const seen = await watchSteps(root);
        await fileInput.setInputFiles(statement());
        await settled(root, heading('Check before you import'));
        await back.click();
        await settled(root, heading('Add your file'));
        await fileInput.setInputFiles(statement());
        await settled(root, heading('Check before you import'));
        await errorReply(page, `${API_URL}/bank-imports`, {method: 'POST'});
        await root.getByRole('button', {name: /^Import /}).click();
        await settled(root, root.getByRole('button', {name: 'Try again'}));
        expect(await seen()).toEqual({from: ['right', 'left', 'right'], most: 1});
      });

      test('back to the banks from a connection that was not finished', async ({
        page,
        freshAccount: _account,
      }) => {
        await page.goto('/add-data?step=returned&result=cancelled&country=NL&bank=Example%20Bank');
        const {root, heading} = addDataPage(page);
        await settled(root, heading("You didn't finish at Example Bank"));
        const seen = await watchSteps(root);
        await root.getByRole('button', {name: 'Choose another bank'}).click();
        await settled(root, heading('Find your bank'));
        expect(await seen()).toEqual({from: ['left'], most: 1});
      });

      test('on from the columns to the check', async ({page, freshAccount: _account}) => {
        await mockFileImport(page, {
          mapper: true,
          proposals: [
            (route) => fulfillJson<BankImportLayoutProposal>(route, layoutProposal(), 201),
          ],
          uploads: [
            refused({code: 'layout_unknown', file: 1}),
            created(importSummary({filesCount: 1})),
          ],
        });
        await openWithImportOn(page, '/add-data?step=file');
        const {root, heading} = addDataPage(page);
        await settled(root, heading('Add your file'));
        await statementImport(page).fileInput.setInputFiles(statement());
        const workOut = root.getByRole('button', {name: 'Work out the columns'});
        await settled(root, workOut);
        const seen = await watchSteps(root);
        await workOut.click();
        await settled(root, root.getByRole('button', {name: 'Looks right'}));
        await root.getByRole('button', {name: 'Looks right'}).click();
        await settled(root, root.getByRole('button', {name: /^Import /}));
        expect((await seen()).from).toEqual(['right', 'right']);
      });

      test('on from the account question to the check', async ({page, freshAccount: _account}) => {
        await mockFileImport(page, {
          uploads: [
            refused({
              statusCode: 409,
              code: 'target_account_unconfirmed',
              accountQuestions: [
                {
                  bank: 'Example Bank',
                  currency: 'EUR',
                  candidates: [],
                  newAccount: true,
                  layoutPreview: layoutProposal().preview,
                },
              ],
            }),
            created(importSummary({filesCount: 1})),
          ],
        });
        await openWithImportOn(page, '/add-data?step=file');
        const {root, heading} = addDataPage(page);
        await settled(root, heading('Add your file'));
        await statementImport(page).fileInput.setInputFiles(statement());
        await settled(root, heading('Which account is this?'));
        const seen = await watchSteps(root);
        await root.getByText('A new account').click();
        await root.getByRole('button', {name: 'Continue', exact: true}).click();
        await settled(root, root.getByRole('button', {name: /^Import /}));
        expect((await seen()).from).toEqual(['right']);
      });
    });

  test('a file refused after leaving says so with a way back, and Add data offers it as Continue', async ({
    page,
    bankData,
  }) => {
    await bankData({bankName: 'Example Bank', accounts: [{name: 'Example Checking'}]});
    await openWithImportOn(page, '/accounts');
    const files = statementImport(page);
    const {goesOn} = addDataPage(page);
    await files.open();
    const release = await holdRequests(page, `${API_URL}/bank-imports/preview`, {method: 'POST'});
    try {
      await files.fileInput.setInputFiles([statementFile('holiday-photo.heic', 'not a statement')]);
      await expect.poll(() => release.held.length).toBe(1);
      const reading = files.sheet.getByRole('button', {
        name: 'holiday-photo.heic Reading your file · 15 bytes',
      });
      await expect(reading).toHaveAttribute('aria-disabled', 'true');
      await expect(page).toHaveURL(/step=file/);
      await files.leave();
    } finally {
      release();
    }
    const refused = toasts(page).filter({hasText: "Can't read this file"});
    await refused.getByRole('button', {name: 'Check'}).click();
    await expect(files.alert).toContainText('Nothing was imported.');
    await files.leave();
    await sidebar(page).addData.click();
    await expect(goesOn).toHaveText("Continue: holiday-photo.heicCouldn't import");
    await goesOn.click();
    await expect(files.alert).toContainText("Can't read this file");
  });

  test('a file Wisp cannot read is refused in the step, and nothing is imported', async ({
    page,
    freshAccount: _account,
  }) => {
    await page.setViewportSize({width: 1440, height: 900});
    await openWithImportOn(page, '/trends');
    await statementImport(page).drop(page.getByRole('main'), [
      {name: 'holiday-photo.heic', content: 'not a statement'},
    ]);

    const {root: sheet, alert} = addDataPage(page);
    await expect(alert).toContainText("Can't read this file");
    await expect(alert).toContainText('Nothing was imported.');
    await sheet.getByRole('button', {name: 'Trends'}).click();
    await expect(page).toHaveURL('/trends');

    await page.goto('/accounts');
    await expect(page.getByRole('heading', {name: 'No accounts yet'})).toBeVisible();
  });
});

test.describe('The import address', () => {
  // Playwright: page.route misses requests a service worker answers.
  test.use({serviceWorkers: 'block', viewport: {width: 1440, height: 900}});

  test('opens the bank picker with its title focused, and leaving leads to Home, then to the page before it', async ({
    page,
    bankData,
  }) => {
    await bankData(ONE_TRANSACTION);
    await openWithImportOn(page, '/trends');
    await page.goto('/import');
    const addData = addDataPage(page);
    await expect(addData.heading(PICKER)).toBeFocused();
    await addData.root.getByRole('button', {name: 'Home', exact: true}).click();

    await expect(page).toHaveURL('/');
    await goToAccountsWithNothingOpen(page);
    await page.goBack();
    await home(page).arrived();
    await page.goBack({waitUntil: 'commit'});
    await expect(page).toHaveURL('/trends');
  });

  test('logged out, asks to log in, then opens the import for a new account', async ({
    page,
    request,
  }) => {
    const account = await createVerifiedAccount(request);
    await page.goto('/import');
    await loginForm(page).submitWith(account.email, account.password);

    const addData = addDataPage(page);
    await expect(addData.heading(PICKER)).toBeVisible();
    await addData.root.getByRole('button', {name: 'Home', exact: true}).click();
    await expect(page).toHaveURL('/');
    await expect(home(page).emptyStateTitle).toBeVisible();
  });

  test("logged out, the address of a bank's file step asks to log in, for a code too, then opens that step", async ({
    page,
    request,
  }) => {
    const account = await createVerifiedAccount(request);
    const address = '/add-data?step=file&bank=rabobank';
    const fileStep = addDataPage(page).heading('Get your file from Rabobank');
    const {submitWith, codeHeading, code, submit} = loginForm(page);
    await page.goto(address);
    await submitWith(account.email, account.password);
    await expect(fileStep).toBeVisible();

    const secret = await turnOnThroughApi(page.request, account.password);
    await page.context().clearCookies();
    await page.goto('about:blank');
    await page.goto(address);
    await submitWith(account.email, account.password);
    await expect(codeHeading).toBeVisible();
    await code.fill(authenticatorCode(secret, 1));
    await submit.click();
    await expect(fileStep).toBeVisible();
  });

  for (const {what, address} of [
    {what: 'an import address', address: '/import'},
    {what: 'the import history', address: '/add-data?step=history'},
  ])
    test(`${what} leads Home when importing is switched off`, async ({
      page,
      freshAccount: _account,
    }) => {
      await mockFileImportOff(page, API_URL);
      await page.goto(address);
      await expect(home(page).emptyStateTitle).toBeVisible();
      await goToAccountsWithNothingOpen(page);
    });
});
