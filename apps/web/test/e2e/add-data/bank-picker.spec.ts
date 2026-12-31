import type {Page} from '@playwright/test';
import {
  BANK_LIST,
  type BankConnectionAspsp,
  type CreateBankRequest,
  OTHER_BANK_EXPORT_STEPS,
} from '@wisp/contracts';

import {
  API_URL,
  APP_ORIGIN_HEADERS,
  addDataPage,
  expect,
  openStatementStep,
  statementImport,
  test,
} from '../../fixtures';
import {errorReply, holdRequests, loseReplies, mockApi, rateLimited} from '../../utils/api-mocks';
import {nextFrames} from '../../utils/bank-refresh';
import {
  CHECKING,
  TODAY,
  importSummary,
  mockFileImport,
  refused,
  sentForm,
} from '../../utils/file-import';
import {animationsSettled, boxOf, layoutShifts, setTextSize} from '../../utils/layout';
import {
  UNKNOWN_TABLE,
  camt053,
  daysAgo,
  reportMapperOn,
  statementFile,
  watchImportPosts,
} from '../../utils/statement-files';
import {countAfterToasts, toasts} from '../../utils/toasts';

const RABOBANK = BANK_LIST.find((bank) => bank.id === 'rabobank')!;
const BOURSOBANK = BANK_LIST.find((bank) => bank.id === 'boursobank')!;
const ING = BANK_LIST.find((bank) => bank.id === 'ing-nl')!;
const DUTCH = BANK_LIST.filter((bank) => bank.country === 'NL');
const FRENCH = BANK_LIST.filter((bank) => bank.country === 'FR');
const SEVERAL_COUNTRIES = BANK_LIST.filter((bank) => bank.country === null);
const UNTESTED =
  "Files from this bank haven't been tested yet. You may have to check the columns once.";
const DONT_SAVE_IN_EXCEL =
  "If you open the file in Excel, don't save it. Excel can change the dates.";
const LOGO =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGNgYGBgAAAABQABpfZFQAAAAABJRU5ErkJggg==';

const PICKER = 'Find your bank';

async function openPicker(page: Page) {
  await page.goto('/accounts');
  await openStatementStep(page);
  const sheet = addDataPage(page).root;
  await expect(sheet.getByRole('heading', {name: PICKER})).toBeVisible();
  await animationsSettled(sheet);
  return sheet;
}

test.describe('the bank picker in Add data', () => {
  // Playwright: page.route misses requests a service worker answers.
  test.use({serviceWorkers: 'block', timezoneId: 'Europe/Amsterdam', locale: 'en-NL'});

  test("lists the likely country's banks, then the banks of several countries, then Another bank", async ({
    page,
    freshAccount: _account,
  }) => {
    await page.setViewportSize({width: 390, height: 844});
    await mockApi<BankConnectionAspsp[]>(page, '**/bank-connections/aspsps', [
      {name: 'RABOBANK', country: 'NL', logoUrl: LOGO},
      {name: 'Revolut', country: 'LT', logoUrl: LOGO},
      {name: 'Knab', country: 'DE', logoUrl: LOGO},
    ]);
    const sheet = await openPicker(page);

    await expect(addDataPage(page).bankSearch).not.toBeFocused();
    await expect(sheet.getByRole('button', {name: 'Country Netherlands'})).toBeVisible();
    await expect(sheet.getByRole('region', {name: 'Your banks'})).toHaveCount(0);
    const rows = sheet.getByRole('option');
    await expect(rows).toHaveCount(DUTCH.length + SEVERAL_COUNTRIES.length + 1);
    for (const [index, bank] of [...DUTCH, ...SEVERAL_COUNTRIES].entries())
      await expect(rows.nth(index)).toContainText(bank.name);
    await expect(rows.nth(DUTCH.length)).toContainText('Several countries');
    await expect(rows.last()).toHaveText('Another bank');
    const logo = (name: string) => sheet.getByRole('option', {name}).locator('img');
    await expect(logo(RABOBANK.name)).toHaveAttribute('src', LOGO);
    await expect(logo('Revolut')).toHaveAttribute('src', LOGO);
    await expect(logo('Knab')).toHaveCount(0);
    await expect(logo('Another bank')).toHaveCount(0);
  });

  test("lists another country's banks, finds banks in every country or in the chosen one, and keeps search and country through Back", async ({
    page,
    freshAccount: _account,
  }) => {
    await page.setViewportSize({width: 390, height: 844});
    const sheet = await openPicker(page);
    const {bankSearch, back, heading} = addDataPage(page);
    const rows = sheet.getByRole('option');
    const chooseCountry = async (shown: string, next: string) => {
      await sheet.getByRole('button', {name: `Country ${shown}`}).click();
      const countries = page.getByRole('dialog', {name: 'Country', exact: true});
      await countries.getByRole('combobox', {name: 'Search countries'}).fill(next);
      await countries.getByRole('option', {name: next}).click();
      await expect(countries).toBeHidden();
    };

    await chooseCountry('Netherlands', 'France');
    await expect(sheet.getByRole('button', {name: 'Country France'})).toBeVisible();
    await expect(rows).toHaveCount(FRENCH.length + SEVERAL_COUNTRIES.length + 1);
    await expect(rows.first()).toContainText(FRENCH[0].name);

    await bankSearch.fill('sparkasse');
    await expect(rows).toHaveText([/^S?Sparkasse\s*Germany$/, 'Another bank']);
    await chooseCountry('All countries', 'France');
    await expect(rows).toHaveText(['Another bank']);
    const noBank = sheet.getByRole('status').filter({hasText: 'No bank called'});
    await expect(noBank).toHaveText(
      'No bank called "sparkasse" in FranceChoose "Another bank" for steps that work for most banks.Clear search',
    );
    await noBank.getByRole('button', {name: 'Clear search'}).click();
    await expect(rows).toHaveCount(FRENCH.length + SEVERAL_COUNTRIES.length + 1);

    await bankSearch.fill('bourso');
    await chooseCountry('All countries', 'France');
    await sheet.getByRole('option', {name: BOURSOBANK.name}).click();
    await expect(heading('Get your file from BoursoBank')).toBeFocused();
    const steps = sheet.getByRole('list', {name: 'How to get the file from BoursoBank'});
    await expect(steps.getByRole('listitem').locator('span:last-child')).toHaveText([
      ...BOURSOBANK.exportSteps.unstated!,
    ]);
    await expect(sheet.getByText(UNTESTED)).toBeVisible();
    await expect(sheet.getByText(DONT_SAVE_IN_EXCEL)).toBeHidden();
    await sheet.getByRole('button', {name: 'Which files can Wisp read?'}).click();
    await expect(sheet.getByText(DONT_SAVE_IN_EXCEL)).toBeVisible();

    await back.click();
    await expect(heading(PICKER)).toBeFocused();
    await expect(bankSearch).toHaveValue('bourso');
    await expect(sheet.getByRole('button', {name: 'Country France'})).toBeVisible();

    await bankSearch.fill('banque populaire');
    await sheet.getByRole('option', {name: 'Banque Populaire'}).click();
    await expect(sheet.getByText('Money (.ofx)')).toBeVisible();
  });

  test('from 1000px only the list scrolls, at one height for every country and search, and Back returns to its place; a low window scrolls the page', async ({
    page,
    freshAccount: _account,
  }) => {
    await page.setViewportSize({width: 1280, height: 640});
    const sheet = await openPicker(page);
    const list = sheet.getByRole('group', {name: 'Search all banks'});
    const options = sheet.getByRole('option');
    const scrolled = () => list.evaluate((box) => box.scrollTop);
    const pageMoves = () => sheet.evaluate((box) => box.scrollHeight > box.clientHeight);
    const height = (await boxOf(list)).height;
    expect(await pageMoves()).toBe(false);
    const row = (await boxOf(options.first())).height;
    expect((height / row) % 1).toBeCloseTo(0.55, 1);

    const search = addDataPage(page).bankSearch;
    await search.fill('No such bank');
    await expect(sheet.getByText('No bank called "No such bank"')).toBeVisible();
    expect((await boxOf(list)).height).toBe(height);
    await search.fill('bank');
    await expect(options.nth(20)).toBeAttached();
    expect((await boxOf(list)).height).toBe(height);

    await search.hover();
    await page.mouse.wheel(0, 300);
    await expect.poll(scrolled).toBe(300);
    await expect(search).toBeInViewport({ratio: 1});
    const seen = options.nth(8);
    const name = (await seen.locator('span').first().textContent())!;
    await seen.click();
    await expect(sheet.getByRole('heading', {name: /^Get your file from/})).toBeVisible();
    await addDataPage(page).back.click();
    await expect(options.filter({hasText: name}).first()).toBeInViewport();
    await expect.poll(scrolled).toBe(300);

    await search.focus();
    for (let presses = 0; presses < 12; presses++) await page.keyboard.press('ArrowDown');
    await expect(sheet.locator('[role=option][data-highlighted]')).toBeInViewport({ratio: 1});

    await page.setViewportSize({width: 1280, height: 420});
    await expect(list).toHaveCSS('overflow-y', 'visible');
    expect(await pageMoves()).toBe(true);
  });

  test('puts the banks imported before first, with the day, and folds their steps', async ({
    page,
    freshAccount: _account,
  }) => {
    await page.clock.setFixedTime(TODAY);
    await page.setViewportSize({width: 1440, height: 900});
    await mockFileImport(page, {
      imports: [
        importSummary({bankId: RABOBANK.id, createdAt: '2025-10-02T09:00:00.000Z'}),
        importSummary({
          id: '00000000-0000-4000-8000-000000000502',
          layout: 'ing-nl',
          createdAt: '2026-10-28T09:00:00.000Z',
        }),
      ],
    });
    const imports = page.waitForResponse(`${API_URL}/bank-imports`);
    await page.goto('/add-data');
    await imports;
    await expect(page.getByRole('button', {name: 'Import history'})).toBeVisible();
    await addDataPage(page)
      .root.getByRole('button', {name: /^Add a statement/})
      .click();
    const sheet = addDataPage(page).root;
    const own = sheet.getByRole('region', {name: 'Your banks'}).getByRole('button');
    await expect(own).toHaveText([
      /ING\s*Last imported 28 Oct$/,
      /Rabobank\s*Last imported 2 Oct 2025$/,
    ]);
    await own.first().click();
    await expect(addDataPage(page).heading('Get your file from ING')).toBeFocused();
    const title = 'How to get the file from ING';
    const steps = sheet.getByRole('list', {name: title});
    await expect(steps).toHaveCount(0);
    await sheet.getByRole('button', {name: title}).click();
    await expect(steps.getByRole('listitem')).toHaveCount(ING.exportSteps.website!.length);
    await expect(sheet.getByRole('link', {name: "Open ING's website"})).toHaveAttribute(
      'href',
      ING.exportSteps.address!,
    );
  });

  const LONGEST_NAMES = [...BANK_LIST].sort((a, b) => b.name.length - a.name.length);
  const ownBanks = (count: number, from: readonly {id: string}[] = BANK_LIST) =>
    from.slice(0, count).map((bank, index) =>
      importSummary({
        id: `00000000-0000-4000-8000-00000000060${index}`,
        bankId: bank.id,
        createdAt: `2026-10-0${index + 1}T09:00:00.000Z`,
      }),
    );

  async function openAfter(
    page: Page,
    known: number | null,
    arriving: number,
    {fails = false, named = BANK_LIST} = {},
  ) {
    await mockFileImport(page, {imports: ownBanks(arriving, named)});
    await page.goto('/accounts');
    await page.evaluate(
      (sizes) => localStorage.setItem('wisp-known-sizes', JSON.stringify(sizes)),
      known === null ? {} : {'own-banks': known},
    );
    if (fails)
      await errorReply(page, `${API_URL}/bank-imports`, {
        body: {statusCode: 500, message: 'Internal server error'},
      });
    const release = await holdRequests(page, `${API_URL}/bank-imports`);
    await page.goto('/add-data?step=bank');
    const {root, bankSearch, heading} = addDataPage(page);
    await expect(bankSearch).toBeVisible();
    const section = root.getByRole('region', {name: 'Your banks'});
    const places = async () => {
      await animationsSettled(root);
      const [title, ...parts] = await Promise.all(
        [
          heading(PICKER),
          bankSearch,
          root.getByRole('button', {name: /^Country/}),
          root.getByRole('listbox', {name: 'Search all banks'}),
        ].map(boxOf),
      );
      return parts.map(({y}) => y - title.y);
    };
    return {root, section, own: section.getByRole('button'), places, release};
  }

  for (const {visit, known, arriving} of [
    {visit: 'a first visit', known: null, arriving: 6},
    {visit: 'a visit after one with as many banks', known: 2, arriving: 2},
    {visit: 'a visit after one with fewer banks', known: 1, arriving: 3},
    {visit: 'a visit after one with more banks', known: 3, arriving: 1},
    {visit: 'a visit after one with banks, now without any', known: 2, arriving: 0},
  ])
    for (const [width, height] of [
      [390, 844],
      [1000, 600],
    ])
      test(`on ${visit} at ${width}px, your banks arriving late move neither the search, the country nor the list, and Back shows them all`, async ({
        page,
        freshAccount: _account,
      }) => {
        await page.setViewportSize({width, height});
        const {root, own, places, release} = await openAfter(page, known, arriving);
        const answered = page.waitForResponse(`${API_URL}/bank-imports`);
        let before: number[];
        try {
          before = await places();
          await expect(own).toHaveCount(0);
        } finally {
          release();
        }
        await (await answered).finished();
        await expect(own).toHaveCount(Math.min(known ?? 0, arriving));
        await nextFrames(page);
        expect(layoutShifts(before, await places())).toEqual([]);

        await root.getByRole('option', {name: 'Another bank'}).click();
        await addDataPage(page).back.click();
        await expect(own).toHaveCount(arriving);
      });

  for (const [width, text] of [
    [320, '150%'],
    [390, '100%'],
  ] as const)
    test(`at ${width}px and ${text} text, your banks with names over several lines keep the height they had on the last visit while they load again`, async ({
      page,
      freshAccount: _account,
    }) => {
      await page.setViewportSize({width, height: 844});
      await setTextSize(page, text);
      const {own, release: arrive} = await openAfter(page, 2, 2, {named: LONGEST_NAMES});
      const {bankSearch} = addDataPage(page);
      try {
        await expect(bankSearch).toBeVisible();
      } finally {
        arrive();
      }
      await expect(own).toHaveCount(2);
      const release = await holdRequests(page, `${API_URL}/bank-imports`);
      let before: number;
      try {
        await page.reload();
        await expect(bankSearch).toBeVisible();
        before = (await boxOf(bankSearch)).y;
        await expect(own).toHaveCount(0);
      } finally {
        release();
      }
      await expect(own).toHaveCount(2);
      expect((await boxOf(bankSearch)).y).toBeCloseTo(before, 0);
    });

  test('your banks keep their room when the list of imports fails, and the next visit has it too', async ({
    page,
    freshAccount: _account,
  }) => {
    await page.setViewportSize({width: 390, height: 844});
    await page.clock.install();
    const {section, own, places, release} = await openAfter(page, 2, 2, {fails: true});
    let before: number[];
    try {
      before = await places();
      await expect(section).toBeVisible();
    } finally {
      release();
    }
    await expect(async () => {
      await page.clock.runFor(4_000);
      await expect(section).toBeHidden();
    }).toPass();
    expect(layoutShifts(before, await places())).toEqual([]);
    await mockFileImport(page, {imports: ownBanks(2)});
    await page.goto('/add-data?step=bank');
    await expect(own).toHaveCount(2);
  });

  test('from 1000px the page scrolls in place of the list as soon as what stands above leaves less than five rows', async ({
    page,
    freshAccount: _account,
  }) => {
    await page.setViewportSize({width: 1000, height: 900});
    const {root, section, own, release} = await openAfter(page, 1, 1);
    try {
      await expect(section).toBeVisible();
    } finally {
      release();
    }
    await expect(own).toHaveCount(1);
    const pageMoves = () => root.evaluate((box) => box.scrollHeight > box.clientHeight);
    const list = root.getByRole('group', {name: 'Search all banks'});
    expect(await pageMoves()).toBe(false);
    await section.evaluate((above) => (above.style.minHeight = '500px'));
    await expect(list).toHaveCSS('overflow-y', 'visible');
    expect(await pageMoves()).toBe(true);
  });

  test('shows the steps for a computer or for the app first, by the width of the window, without waiting for earlier imports', async ({
    page,
    freshAccount: _account,
  }) => {
    await page.setViewportSize({width: 1000, height: 900});
    const release = await holdRequests(page, `${API_URL}/bank-imports`);
    await page.goto('/add-data?step=file&bank=ing-nl');
    const sheet = addDataPage(page).root;
    const steps = sheet
      .getByRole('list', {name: 'How to get the file from ING'})
      .getByRole('listitem');
    const {app, website} = ING.exportSteps;
    try {
      await expect(steps).toHaveCount(website!.length);
      expect(release.held).toHaveLength(1);
    } finally {
      release();
    }
    await sheet.getByRole('button', {name: 'In the ING app instead'}).click();
    await expect(sheet.getByRole('list', {name: 'In the app'})).toHaveText(app![0]);

    await page.setViewportSize({width: 999, height: 900});
    await expect(steps).toHaveText([...app!]);
    await expect(sheet.getByRole('button', {name: 'On a computer instead'})).toBeVisible();
  });

  test('after a change of bank for another file of an import, a reload and Back keep the bank picked last', async ({
    page,
    freshAccount: _account,
  }) => {
    await page.setViewportSize({width: 1440, height: 900});
    await mockFileImport(page, {
      imports: [
        importSummary({
          bankId: RABOBANK.id,
          filesCount: 1,
          statementGaps: [
            {
              bankAccountId: CHECKING.id,
              from: '2026-06-01',
              to: '2026-06-30',
              amount: '-12.50',
              currency: 'EUR',
            },
          ],
        }),
      ],
    });
    await page.goto('/add-data?step=history');
    const {root: sheet, heading, bankSearch} = addDataPage(page);
    await sheet.getByRole('button', {name: /212 new/}).click();
    await sheet.getByRole('button', {name: 'Add a statement'}).click();
    await expect(heading('Get your file from Rabobank')).toBeVisible();
    await sheet.getByRole('button', {name: 'Change bank'}).click();
    await bankSearch.fill('bourso');
    await sheet.getByRole('option', {name: BOURSOBANK.name}).click();
    await expect(heading('Get your file from BoursoBank')).toBeVisible();
    await expect(sheet.getByRole('button', {name: 'Change bank'})).toHaveCount(0);
    await expect(page).toHaveURL(new RegExp(`bank=${BOURSOBANK.id}`));
    await page.reload();
    await expect(heading('Get your file from BoursoBank')).toBeVisible();
    await page.goBack();
    await expect(heading(PICKER)).toBeVisible();
    await page.goForward();
    await expect(heading('Get your file from BoursoBank')).toBeVisible();
  });

  test("imports a tested bank's file with the bank's id, and doesn't ask for its name after a PDF", async ({
    page,
    freshAccount: _account,
  }) => {
    await page.setViewportSize({width: 390, height: 844});
    const sheet = await openPicker(page);
    await addDataPage(page).bankSearch.fill('rabo');
    await sheet.getByRole('option', {name: RABOBANK.name}).click();
    await expect(sheet.getByText(UNTESTED)).toHaveCount(0);

    const files = statementImport(page);
    await files.fileInput.setInputFiles([statementFile('statement.pdf', '%PDF-1.4\n%Example\n')]);
    await expect(files.alert.getByText("PDF statements can't be read yet")).toBeVisible();
    await expect(sheet.getByRole('button', {name: 'Tell us your bank'})).toHaveCount(0);

    const sent = await watchImportPosts(page);
    await files.fileInput.setInputFiles([
      statementFile(
        'rabobank.xml',
        camt053({entries: [{amount: '-12.50', day: daysAgo(3), info: 'Example Shop'}]}),
      ),
    ]);
    await expect(files.checkHeading).toBeVisible();
    await files.confirm();
    await expect(sheet.getByRole('heading', {name: 'Statement imported'})).toBeVisible();
    const form = {files: ['rabobank.xml'], fields: {bankId: RABOBANK.id}};
    expect(sent.previews.map(sentForm)).toEqual([form]);
    expect(sent.uploads.map(sentForm)).toMatchObject([form]);
  });

  test('a file whose columns cannot be worked out leads to Tell us your bank, which sends no file', async ({
    page,
    freshAccount: _account,
  }) => {
    await page.setViewportSize({width: 390, height: 844});
    await reportMapperOn(page);
    const proposals: string[] = [];
    page.on('request', (request) => {
      if (request.url() === `${API_URL}/bank-imports/layout-proposals`)
        proposals.push(sentForm(request).fields.bankId);
    });
    await errorReply(page, `${API_URL}/bank-imports/layout-proposals`, {
      status: 422,
      body: {statusCode: 422, message: 'Refused.', code: 'layout_not_mappable', file: 1},
    });
    const requests: {contentType: string | null; body: unknown}[] = [];
    page.on('request', async (request) => {
      if (request.url() !== `${API_URL}/bank-imports/bank-requests`) return;
      requests.push({
        contentType: await request.headerValue('content-type'),
        body: request.postDataJSON(),
      });
    });
    const release = await holdRequests(page, `${API_URL}/bank-imports/bank-requests`);
    await errorReply(page, `${API_URL}/bank-imports/bank-requests`, {
      times: 1,
      body: {statusCode: 500, message: 'Server error'},
    });
    const fail = await holdRequests(page, `${API_URL}/bank-imports/bank-requests`, {times: 1});
    const sheet = await openPicker(page);

    await sheet.getByRole('option', {name: 'Another bank'}).click();
    await expect(
      sheet
        .getByRole('list', {name: 'How to get the file from your bank'})
        .getByRole('listitem')
        .locator('span:last-child'),
    ).toHaveText([...OTHER_BANK_EXPORT_STEPS]);
    const preview = page.waitForRequest(`${API_URL}/bank-imports/preview`);
    await statementImport(page).fileInput.setInputFiles([
      statementFile('export.csv', UNKNOWN_TABLE),
    ]);
    await sheet.getByRole('button', {name: 'Work out the columns'}).click();
    await expect(addDataPage(page).alert).toContainText("Couldn't work out this file's columns");
    expect(sentForm(await preview).fields).toEqual({bankId: 'other'});
    expect(proposals).toEqual(['other']);

    await sheet.getByRole('button', {name: 'Tell us your bank'}).click();
    await expect(sheet.getByRole('heading', {name: 'Tell us your bank'})).toBeVisible();
    await expect(
      sheet.getByText("Your file isn't sent. Only the bank's name, country and file type are.", {
        exact: true,
      }),
    ).toBeVisible();
    const send = sheet.getByRole('button', {name: 'Send'});
    await expect(send).toBeDisabled();

    await sheet.getByLabel('Bank name').fill('Example Regional Bank');
    await sheet.getByRole('button', {name: /^Country/}).press('Enter');
    await page
      .getByRole('dialog', {name: 'Country', exact: true})
      .getByRole('option', {name: 'Netherlands'})
      .click();
    const country = sheet.getByRole('button', {name: 'Country Netherlands'});
    await expect(country).toBeFocused();
    const fileTypes = sheet.getByRole('group', {name: 'Files it lets you download'});

    const still = [sheet.getByRole('heading', {level: 1}), addDataPage(page).back];
    const places = async () => {
      const boxes = [];
      for (const width of [390, 1440]) {
        await page.setViewportSize({width, height: 1000});
        for (const one of still) boxes.push(await boxOf(one));
      }
      return boxes;
    };
    const before = await places();
    const sending = sheet.getByRole('button', {name: 'Sending…'});
    const name = sheet.getByLabel('Bank name');
    await name.press('Enter');
    let firstSend: typeof before;
    try {
      await sending.waitFor();
      firstSend = await places();
    } finally {
      fail();
    }
    await expect(addDataPage(page).alert).toContainText("Couldn't send this. Try again.");
    const failure = await places();
    await expect(name).toBeFocused();
    expect(await countAfterToasts(page, toasts(page))).toBe(0);
    await fileTypes.getByRole('checkbox', {name: 'Excel'}).click();
    await fileTypes.getByRole('checkbox', {name: 'CSV'}).click();

    const again = sheet.getByRole('button', {name: 'Try again'});
    await again.click();
    try {
      await expect(sending).toBeFocused();
      await expect(addDataPage(page).back).toHaveAttribute('aria-disabled', 'true');
      await expect(fileTypes.getByRole('checkbox', {disabled: false})).toHaveCount(0);
      await country.press('Enter');
      await expect(country).toBeFocused();
      const shown = {firstSend, failure, secondSend: await places()};
      expect(layoutShifts({firstSend: before, failure: before, secondSend: before}, shown)).toEqual(
        [],
      );
    } finally {
      release();
    }
    await expect(sheet.getByRole('heading', {name: 'Sent'})).toBeFocused();
    await expect(sheet.getByText("You won't get a reply.")).toBeVisible();
    const sent = (fileTypes: CreateBankRequest['fileTypes']) => ({
      contentType: 'application/json',
      body: {bankName: 'Example Regional Bank', country: 'NL', fileTypes},
    });
    expect(requests).toEqual([sent([]), sent(['csv', 'excel'])]);

    await sheet.getByRole('button', {name: 'Done'}).click();
    await expect(sheet).toBeHidden();
  });

  test('Tell us your bank says when a request may have arrived, when there were too many and when Wisp cannot be reached', async ({
    page,
    context,
    freshAccount: _account,
  }) => {
    await mockFileImport(page, {uploads: [refused({code: 'pdf_not_supported', file: 1})]});
    await rateLimited(page, `${API_URL}/bank-imports/bank-requests`);
    const lost = await loseReplies(page, `${API_URL}/bank-imports/bank-requests`, {times: 1});
    await page.goto('/add-data?step=file');
    const {root, alert} = addDataPage(page);
    await statementImport(page).fileInput.setInputFiles([statementFile('statement.pdf', 'PDF')]);
    await root.getByRole('button', {name: 'Tell us your bank'}).click();
    const name = root.getByLabel('Bank name');
    await name.fill('Example Regional Bank');
    await name.press('Enter');
    await expect(alert).toHaveText("Couldn't confirm it. You can send it again.");
    expect(lost).toHaveLength(1);
    await name.press('Enter');
    await expect(alert).toHaveText('Too many requests. Try again in 30 seconds.');
    await context.setOffline(true);
    await name.press('Enter');
    await expect(alert).toHaveText("Can't reach Wisp. Try again in a moment.");
    expect(await countAfterToasts(page, toasts(page))).toBe(0);
  });

  test('a mouse press in a search field rings only the field, and an arrow key marks the row that Enter takes', async ({
    page,
    freshAccount: _account,
  }) => {
    await mockFileImport(page, {uploads: [refused({code: 'pdf_not_supported', file: 1})]});
    await page.goto('/add-data?step=file');
    const {root} = addDataPage(page);
    await statementImport(page).fileInput.setInputFiles([statementFile('statement.pdf', 'PDF')]);
    await root.getByRole('button', {name: 'Tell us your bank'}).click();
    await root.getByRole('button', {name: 'Country Netherlands'}).click();
    const countries = page.getByRole('dialog', {name: 'Country', exact: true});
    const search = countries.getByRole('combobox', {name: 'Search countries'});
    const marked = countries.locator('[role=option][data-highlighted]');
    const ring = () => marked.evaluate((row) => getComputedStyle(row, '::before').outlineStyle);
    await search.click();
    await expect(search).toBeFocused();
    await expect(marked).toHaveText('Netherlands');
    expect(await ring()).toBe('none');
    await search.press('ArrowDown');
    await expect.poll(ring).toBe('solid');
    await search.blur();
    await expect(marked).toHaveCount(0);
    await search.focus();
    await expect.poll(ring).toBe('solid');
    const next = await marked.textContent();
    await search.press('Enter');
    await expect(root.getByRole('button', {name: `Country ${next}`})).toBeFocused();
  });
});

test.describe('the bank picker for a browser whose region it does not list', () => {
  // Playwright: page.route misses requests a service worker answers.
  test.use({serviceWorkers: 'block', timezoneId: 'America/New_York', locale: 'en-US'});

  test("opens at the country of the account's time zone", async ({
    page,
    freshAccount: _account,
  }) => {
    const zoned = await page.request.patch(`${API_URL}/accounts/me`, {
      data: {timeZone: 'Europe/Amsterdam'},
      headers: APP_ORIGIN_HEADERS,
    });
    expect(zoned.ok()).toBe(true);
    const sheet = await openPicker(page);

    await expect(sheet.getByRole('button', {name: 'Country Netherlands'})).toBeVisible();
    await expect(sheet.getByRole('option').first()).toContainText(DUTCH[0].name);
  });
});
