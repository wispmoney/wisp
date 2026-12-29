import type {Locator, Page} from '@playwright/test';
import type {
  BankConnectionAspsp,
  BankConnectionAuthorizationResponse,
  BankLogo,
  ErrorResponse,
  TestBankDataRequest,
  TestBankDataResponse,
} from '@wisp/contracts';

import {API_URL, addDataPage, expect, test} from '../../fixtures';
import {
  FILE_IMPORT_OFF,
  bankProvider,
  failChunkLoad,
  fulfillJson,
  holdRequests,
  mockApi,
  rateLimited,
  routeBankConnectionsApi,
  stackSetting,
} from '../../utils/api-mocks';
import {expectBankConnectionLine} from '../../utils/bank-connections';
import {
  animationsSettled,
  atDoubleText,
  atLargeText,
  atUsualText,
  boxOf,
  expectLoaded,
  expectNoHorizontalOverflow,
  expectTheme,
  layoutShifts,
  pageScroller,
  scrollUnderFinger,
  storeTheme,
  wheelIntoView,
  wordsUnder,
} from '../../utils/layout';
import {countAfterToasts} from '../../utils/toasts';

const AUTHORIZATION_URL = 'https://auth.example.test/consent';

/** Enable Banking: ships bank logos as wide wordmarks. */
const wordmark = (text: string) =>
  `data:image/svg+xml,${encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 100"><text x="0" y="76" font-family="Arial" font-size="80" font-weight="700" fill="#1d3b8f">${text}</text></svg>`,
  )}`;

const NARROW_LOGO =
  '<svg xmlns="http://www.w3.org/2000/svg" width="40" height="100"><rect width="40" height="100" fill="#00145a"/></svg>';

const BANKS: BankConnectionAspsp[] = [
  {
    name: 'Example Bank',
    country: 'NL',
    logoUrl: wordmark('EXAMPLE'),
    logo: {metadataUrl: '/bank-connections/aspsps/logos/NL/example'},
  },
  {name: 'Example Savings Bank', country: 'NL', logoUrl: wordmark('SAVINGS')},
  {name: 'Örnsköld Example Bank', country: 'NL'},
  ...Array.from({length: 12}, (_, index) => ({
    name: `Example Regional Bank ${index + 1}`,
    country: 'NL',
    logo: {metadataUrl: `/bank-connections/aspsps/logos/NL/region-${index}`},
  })),
  {
    name: 'Esimerkki Pankki',
    country: 'FI',
    logoUrl: `data:image/svg+xml,${encodeURIComponent(NARROW_LOGO)}`,
  },
  {name: 'Demo Pankki', country: 'FI'},
  {name: 'Beispielbank', country: 'DE'},
  {name: 'Musterbank', country: 'AT'},
];

const LONG_NAME =
  'Raiffeisenbank Example-Musterstadt-Beispieldorf eG Genossenschaftliche Privatkundenfiliale Nord';
const UNBROKEN_NAME = 'Volksbankbeispielmusterstadtgenossenschaftsbankfiliale';
const BROKEN_LOGO_URL = 'https://logos.example.test/missing-wordmark.png';

const WORST_CASE_BANKS: BankConnectionAspsp[] = [
  {name: LONG_NAME, country: 'DE'},
  {name: UNBROKEN_NAME, country: 'DE', logoUrl: wordmark('VOLKSBANKBEISPIEL')},
  {name: 'Q', country: 'DE'},
  {
    name: 'Broken Logo Example Bank',
    country: 'DE',
    logoUrl: BROKEN_LOGO_URL,
    logo: {metadataUrl: '/bank-connections/aspsps/logos/DE/broken'},
  },
  ...Array.from({length: 246}, (_, index) => ({
    name: `Example Regional Bank ${String(index + 1).padStart(3, '0')}`,
    country: 'DE',
    logo: {metadataUrl: `/bank-connections/aspsps/logos/DE/region-${index}`},
  })),
  {name: 'Shembull Bank', country: 'XK'},
  {name: 'Beispiel Kantonalbank', country: 'CH'},
  {name: 'Example Pacific Bank', country: 'QO'},
  {
    name: 'Example Bank',
    country: 'NL',
    logoUrl: wordmark('EXAMPLE'),
    logo: {metadataUrl: '/bank-connections/aspsps/logos/NL/example'},
  },
];

type BankData = (data: TestBankDataRequest) => Promise<TestBankDataResponse>;

async function connectedIn(bankData: BankData, countries: string[]) {
  for (const country of countries)
    await bankData({bankName: `Example ${country} Bank`, bankCountry: country, accounts: [{}]});
}

async function mockPickerPage(page: Page, {banks = BANKS}: {banks?: BankConnectionAspsp[]} = {}) {
  await page.emulateMedia({reducedMotion: 'reduce'});
  await mockApi<BankConnectionAspsp[]>(page, '**/bank-connections/aspsps', banks);
  await mockApi<BankLogo>(page, '**/bank-connections/aspsps/logos/*/region-*', {
    url: '/example-bank-light.svg',
  });
  await mockApi<BankLogo>(page, '**/bank-connections/aspsps/logos/DE/broken', {
    url: BROKEN_LOGO_URL,
  });
  await mockApi<BankLogo>(page, '**/bank-connections/aspsps/logos/NL/example', {
    url: '/example-bank-light.svg',
  });
  await bankProvider(page, '**/example-bank-light.svg', (route) =>
    route.fulfill({status: 200, contentType: 'image/svg+xml', body: NARROW_LOGO}),
  );
  const authorizations: unknown[] = [];
  await bankProvider(page, '**/bank-connections/authorize', async (route) => {
    authorizations.push(route.request().postDataJSON());
    await fulfillJson<BankConnectionAuthorizationResponse>(
      route,
      {authorizationUrl: AUTHORIZATION_URL},
      201,
    );
  });
  await bankProvider(page, AUTHORIZATION_URL, (route) =>
    route.fulfill({status: 200, contentType: 'text/html', body: '<p>Example bank consent</p>'}),
  );
  return authorizations;
}

async function expectFlag(scope: Locator) {
  const flag = scope.locator('img');
  await expect(flag).toBeVisible();
  await expect
    .poll(() => flag.evaluate((image: HTMLImageElement) => image.naturalWidth))
    .toBeGreaterThan(0);
}

const parts = (page: Page) => {
  const {root, bankSearch: search} = addDataPage(page);
  return {
    root,
    search,
    banks: root.getByRole('listbox', {name: 'Search all banks'}).getByRole('option'),
    country: root.getByRole('button', {name: /^Country/}),
  };
};

async function chooseCountry(page: Page, name: RegExp) {
  await parts(page).country.click();
  await page.getByRole('option', {name}).click();
}

test.describe('Find your bank', () => {
  for (const {width, height, theme} of [
    {width: 1440, height: 700, theme: 'light'},
    {width: 390, height: 700, theme: 'dark'},
    {width: 390, height: 844, theme: 'light'},
  ] as const)
    test(`lists the likely country's banks where the loading rows stood at ${width} x ${height} in ${theme}, and loads logos as they scroll in`, async ({
      page,
      bankData,
    }) => {
      await page.setViewportSize({width, height});
      await storeTheme(page, theme);
      await connectedIn(bankData, ['NL']);
      await mockPickerPage(page);
      const logoReads: string[] = [];
      page.on('request', (request) => {
        const {pathname} = new URL(request.url());
        if (/\/aspsps\/logos\/NL\/region-[^/]*$/.test(pathname)) logoReads.push(pathname);
      });
      await page.goto('/accounts');
      const {root, search, banks, country} = parts(page);
      const title = root.getByRole('heading', {level: 1});
      const loading = root.getByRole('status').filter({hasText: 'Loading banks…'});
      const importInstead = root.getByRole('button', {name: 'Add a statement instead'});
      const release = await holdRequests(page, '**/bank-connections/aspsps');
      let before!: Awaited<ReturnType<typeof boxOf>>[];
      try {
        await addDataPage(page).openConnect();
        await animationsSettled(root);
        const row = loading.locator(':scope > span').nth(1);
        await expect(row.locator('.rounded-full')).toHaveCount(2);
        await expect(row.locator('svg')).toHaveCount(0);
        await expect(country).toHaveText('Netherlands');
        before = await Promise.all([title, search, country, importInstead, row].map(boxOf));
      } finally {
        release();
      }
      await expect(banks).toHaveCount(15);
      await expect(loading).toHaveCount(0);
      const after = [title, search, country, importInstead, banks.first()];
      expect(layoutShifts(before, await Promise.all(after.map(boxOf)))).toEqual([]);
      await expect(title).toBeFocused();
      await expect(search).toHaveValue('');
      await expect(country).toHaveText('Netherlands');
      await expectTheme(page, theme);

      expect(logoReads.length).toBeLessThan(12);
      await wheelIntoView(page, banks.last());
      await expect.poll(() => logoReads.some((path) => path.endsWith('/region-8'))).toBe(true);
    });

  test.describe('in en-NL', () => {
    test.use({locale: 'en-NL', viewport: {width: 390, height: 844}});

    test('a country and a search given while the banks load narrow the list as it arrives', async ({
      page,
      freshAccount: _account,
    }) => {
      await mockPickerPage(page);
      const {root, search, banks, country} = parts(page);
      const release = await holdRequests(page, '**/bank-connections/aspsps');
      try {
        await page.goto('/add-data?step=find');
        await expect(root.getByText('Loading banks…')).toBeAttached();
        await expect(country).toHaveText('Netherlands');
        await chooseCountry(page, /^Austria/);
        await search.fill('muster');
      } finally {
        release();
      }
      await expect(banks).toHaveText([/MusterbankAustria$/]);
      await expect(search).toHaveValue('muster');
      await expect(search).toBeFocused();
      await search.fill('');
      await expect(country).toHaveText('Austria');
    });

    test('a country chosen while the banks load stays when none of its banks arrive, and the list says so', async ({
      page,
      freshAccount: _account,
    }) => {
      await mockPickerPage(page, {banks: BANKS.filter((bank) => bank.country !== 'AT')});
      const {root, banks, country} = parts(page);
      const release = await holdRequests(page, '**/bank-connections/aspsps');
      try {
        await page.goto('/add-data?step=find');
        await expect(country).toHaveText('Netherlands');
        await chooseCountry(page, /^Austria/);
      } finally {
        release();
      }
      await expect(root.getByRole('status')).toContainText([
        'No banks in Austria can be connected yet.',
      ]);
      await expect(country).toHaveText('Austria');
      await expect(banks).toHaveCount(0);
      await expect(page).toHaveURL(/country=AT/);
    });

    test('an empty list of banks that arrives first says that none are available', async ({
      page,
      freshAccount: _account,
    }) => {
      await mockPickerPage(page, {banks: []});
      const release = await holdRequests(page, '**/bank-connections');
      try {
        await page.goto('/add-data?step=find');
        await expect(parts(page).root.getByText('No banks can be connected yet.')).toBeVisible();
      } finally {
        release();
      }
    });

    for (const [width, height] of [
      [390, 844],
      [768, 1024],
      [1440, 900],
    ])
      test(`at ${width} x ${height} a list that fails or has one bank leaves the search in use, the country and the link below where they are`, async ({
        page,
        freshAccount: _account,
      }) => {
        await page.setViewportSize({width, height});
        await mockPickerPage(page);
        const {root, search, banks, country} = parts(page);
        const importInstead = root.getByRole('button', {name: 'Add a statement instead'});
        const places = async () => {
          await animationsSettled(root);
          return Promise.all([search, country, importInstead].map(boxOf));
        };
        await rateLimited(page, '**/bank-connections/aspsps', {times: 1});
        const release = await holdRequests(page, '**/bank-connections/aspsps');
        let before: Awaited<ReturnType<typeof places>>;
        try {
          await page.goto('/add-data?step=find');
          await chooseCountry(page, /^Austria/);
          await search.fill('muster');
          before = await places();
        } finally {
          release();
        }
        const failure = root.getByRole('alert').filter({hasText: "Couldn't load banks"});
        await expect(failure).toBeVisible();
        await expect(search).toBeFocused();
        await expect(search).toHaveValue('muster');
        await expect(country).toHaveText('All countries');
        expect(layoutShifts(before, await places())).toEqual([]);

        await root.getByRole('button', {name: 'Try again'}).click();
        await expect(banks).toHaveText([/Musterbank/]);
        await expect(search).toHaveValue('muster');
        expect(layoutShifts(before, await places())).toEqual([]);

        await search.fill('');
        await chooseCountry(page, /^Netherlands/);
        await expect(banks.nth(12)).toBeAttached();
        const tops = (boxes: typeof before) => boxes.map(({y}) => y);
        expect(layoutShifts(tops(before), tops(await places()))).toEqual([]);
      });

    test('finds a bank in every country by its name without accents, and says when none has the name', async ({
      page,
      freshAccount: _account,
    }) => {
      await mockPickerPage(page);
      await page.goto('/accounts');
      await addDataPage(page).openConnect();
      const {root, search, banks, country} = parts(page);
      await search.fill('ornskold');
      await expect(banks).toHaveText([/Örnsköld Example BankNetherlands$/]);
      await search.fill('muster');
      await expect(banks).toHaveText([/MusterbankAustria$/]);
      await expect(country).toHaveText('All countries');
      await search.fill('bank');
      await expect(banks).toHaveCount(17);
      await chooseCountry(page, /^Germany/);
      await expect(country).toHaveText('Germany');
      await expect(banks).toHaveText([/Beispielbank$/]);
      await search.fill('muster');
      await expect(root.getByRole('status').filter({hasText: 'No bank called'})).toHaveText(
        'No bank called "muster" in GermanyYou can add a statement instead.Clear search',
      );
      await root.getByRole('status').getByRole('button', {name: 'Clear search'}).click();
      await expect(search).toHaveValue('');
      await expect(search).toBeFocused();
      await expect(banks).toHaveText([/Beispielbank$/]);
      await search.fill('muster');
      await expect(banks).toHaveText([/MusterbankAustria$/]);
      await expect(country).toHaveText('All countries');
      await search.fill('Example Credit');
      await expect(banks).toHaveCount(0);
      await expect(root.getByRole('status').filter({hasText: 'No bank called'})).toHaveText(
        'No bank called "Example Credit"You can add a statement instead.Clear search',
      );
      await root.getByRole('button', {name: 'Add a statement instead'}).click();
      await expect(addDataPage(page).heading('Find your bank')).toBeFocused();
    });

    test('without file import, a search for a bank that is not listed advises on the spelling', async ({
      page,
      freshAccount: _account,
    }) => {
      await mockPickerPage(page);
      await stackSetting(page, `${API_URL}/bank-imports`, (route) =>
        fulfillJson<ErrorResponse>(route, FILE_IMPORT_OFF, 404),
      );
      await page.goto('/add-data?step=find');
      const {root, search} = parts(page);
      await search.fill('Example Credit');
      await expect(root.getByRole('status').filter({hasText: 'No bank called'})).toHaveText(
        'No bank called "Example Credit"Check the spelling, or try a shorter word.Clear search',
      );
      await expect(root.getByRole('button', {name: 'Add a statement instead'})).toHaveCount(0);
    });

    test('connects a bank in a country picked from the list, and keeps that country through Back, a reload and opening Add data again', async ({
      page,
      freshAccount: _account,
    }) => {
      const authorizations = await mockPickerPage(page);
      await page.goto('/accounts');
      const addData = addDataPage(page);
      await addData.openConnect();
      const {root, banks, country} = parts(page);
      await country.click();
      const countries = page.getByRole('option');
      await expect(countries.filter({hasText: 'Netherlands'}).last()).toHaveAttribute(
        'aria-selected',
        'true',
      );
      await expect(countries.filter({hasText: /Finland/})).toHaveText(/2 banks$/);
      await expect(countries.filter({hasText: /Germany/})).toHaveText(/1 bank$/);
      await expectFlag(countries.filter({hasText: /Finland/}));
      const countrySearch = page.getByRole('combobox', {name: 'Search countries'});
      await countrySearch.fill('Atlantis');
      await expect(page.getByText('No country called "Atlantis"')).toBeVisible();
      await countrySearch.fill('');
      await countries.filter({hasText: /Finland/}).click();
      await expect(country).toHaveText('Finland');
      await expectFlag(country);
      await expect(banks).toHaveCount(2);

      const esimerkki = root.getByRole('option', {name: 'Esimerkki Pankki'});
      await esimerkki.click();
      await expect(addData.heading('Connect Esimerkki Pankki')).toBeFocused();
      await page.goBack();
      await expect(country).toHaveText('Finland');
      await page.reload();
      await expect(country).toHaveText('Finland');
      await addData.close.or(root.getByRole('button', {name: 'Accounts', exact: true})).click();
      await expect(root).toBeHidden();
      expect(authorizations).toEqual([]);

      await addData.openConnect();
      await chooseCountry(page, /^Finland/);
      await addData.leave();
      await expect(page.getByRole('button', {name: 'Connect a bank'})).toBeFocused();
      await addData.openConnect();
      await expect(country).toHaveText('Finland');
      await esimerkki.click();
      await expectBankConnectionLine(root);
      await root.getByRole('button', {name: 'Continue to Esimerkki Pankki'}).click();
      await expect(page).toHaveURL(AUTHORIZATION_URL);
      expect(authorizations).toEqual([{aspspName: 'Esimerkki Pankki', aspspCountry: 'FI'}]);
    });

    test('keeps the country and the search a person started with when connected banks load later', async ({
      page,
      bankData,
    }) => {
      await connectedIn(bankData, ['DE', 'DE']);
      await mockPickerPage(page);
      let releaseConnections!: () => void;
      const connectionsHeld = new Promise<void>((resolve) => (releaseConnections = resolve));
      await routeBankConnectionsApi(page, async (route) => {
        await connectionsHeld;
        await route.fallback();
      });
      try {
        await page.goto('/add-data');
        await addDataPage(page).connect.click();
        const {search, country, banks} = parts(page);
        await expect(country).toHaveText('Netherlands');
        await search.fill('savings');
        const loaded = page.waitForResponse((response) =>
          response.url().endsWith('/bank-connections'),
        );
        releaseConnections();
        await loaded;
        await expect(search).toHaveValue('savings');
        await expect(banks).toHaveCount(1);
        await search.fill('');
        await expect(country).toHaveText('Netherlands');
      } finally {
        releaseConnections();
      }
    });
  });

  for (const {name, locale, connections, files = 0, expected} of [
    {
      name: 'the country of most connected banks',
      locale: 'en-NL',
      connections: ['DE', 'DE', 'NL'],
      expected: 'Germany',
    },
    {
      name: "the browser's region without connected banks",
      locale: 'en-FI',
      connections: [],
      expected: 'Finland',
    },
    {
      name: "the browser's region when only files were imported",
      locale: 'en-FI',
      connections: [],
      files: 1,
      expected: 'Finland',
    },
    {
      name: 'the first country when the browser region has no banks',
      locale: 'en-US',
      connections: [],
      expected: 'Austria',
    },
  ])
    test.describe(`in ${locale}`, () => {
      test.use({locale});

      test(`starts with ${name}`, async ({page, bankData}) => {
        await connectedIn(bankData, connections);
        for (let index = 0; index < files; index++)
          await bankData({statementFiles: true, accounts: [{name: 'Example Card'}]});
        await mockPickerPage(page);
        await page.goto('/accounts');
        await expect(page.getByRole('heading', {name: 'Accounts', level: 1})).toBeVisible();
        await expectLoaded(page);
        await addDataPage(page).openConnect();
        await expect(parts(page).country).toHaveText(expected);
      });
    });

  for (const width of [320, 1440])
    test(`at ${width}px, loading rows are as high as the banks, and the country shows whole, at every text size`, async ({
      page,
      freshAccount: _account,
    }) => {
      await page.setViewportSize({width, height: 844});
      await mockPickerPage(page);
      const release = await holdRequests(page, '**/bank-connections/aspsps');
      const {root, banks, country} = parts(page);
      const heights: number[] = [];
      const measure = (row: Locator) => async () => {
        const {y, height} = await boxOf(row);
        heights.push(y, height);
      };
      try {
        await page.goto('/add-data?step=find&country=NL');
        const row = root.getByText('Loading banks…').locator('xpath=following-sibling::span[1]');
        await expect(row).toBeVisible();
        await measure(row)();
        await atLargeText(page, measure(row));
        await atDoubleText(page, measure(row));
      } finally {
        release();
      }
      const bank = banks.first();
      await expect(bank).toBeVisible();
      for (const text of [atUsualText, atLargeText])
        await text(page, async () => expect(await wordsUnder(country)).toEqual([]));
      const loading = heights.splice(0);
      await measure(bank)();
      await atLargeText(page, async () => {
        await measure(bank)();
        const name = country.getByText('Netherlands', {exact: true});
        expect(await name.evaluate((part) => part.scrollWidth - part.clientWidth)).toBe(0);
      });
      await atDoubleText(page, measure(bank));
      expect(loading).toEqual(heights);
    });

  test.describe('on a touch phone', () => {
    test.use({viewport: {width: 390, height: 844}, hasTouch: true, isMobile: true});

    test('a finger scrolls the bank list', async ({page, browserName, freshAccount: _account}) => {
      test.skip(browserName !== 'chromium', "Only Chromium's DevTools protocol sends touches.");
      await mockPickerPage(page, {banks: WORST_CASE_BANKS});
      await page.goto('/accounts');
      await addDataPage(page).openConnect();
      await chooseCountry(page, /^Germany/);
      const {root, banks} = parts(page);
      await expect(banks).toHaveCount(250);
      await animationsSettled(root);
      await scrollUnderFinger(page, {x: 0, y: 200, width: 390, height: 560}, browserName);
      await expect
        .poll(() => pageScroller(page).evaluate(({scrollTop}) => scrollTop))
        .toBeGreaterThan(200);
      await expect(banks.first()).not.toBeInViewport();
    });
  });

  test('offers a retry in place of the list when the banks cannot load', async ({
    page,
    bankData,
  }) => {
    await connectedIn(bankData, ['NL']);
    await mockPickerPage(page);
    let available = false;
    await rateLimited(page, '**/bank-connections/aspsps', {when: () => !available});
    await page.goto('/accounts');
    const {heading} = addDataPage(page);
    await addDataPage(page).openConnect();
    const alert = parts(page).root.getByRole('alert');
    await expect(alert).toContainText("Couldn't load banks");
    expect(await countAfterToasts(page, page.getByText(/Too many requests/))).toBeLessThan(2);
    const title = await boxOf(heading('Find your bank'));

    const tryAgain = parts(page).root.getByRole('button', {name: 'Try again'});
    const list = parts(page).root.getByRole('group', {name: 'Search all banks'});
    for (const text of [atUsualText, atLargeText])
      await text(page, async () => {
        const [button, room] = await Promise.all([tryAgain, list].map(boxOf));
        expect(button.x).toBeGreaterThanOrEqual(room.x);
      });

    available = true;
    await tryAgain.click();
    await expect(parts(page).country).toHaveText('Netherlands');
    expect(await boxOf(heading('Find your bank'))).toEqual(title);
  });

  test('says so when the provider offers no banks', async ({page, freshAccount: _account}) => {
    await mockPickerPage(page, {banks: []});
    await page.goto('/accounts');
    const picker = await addDataPage(page).openConnect();
    await expect(picker.getByRole('status')).toContainText('No banks can be connected yet.');
  });

  for (const {width, theme} of [
    {width: 320, theme: 'dark'},
    {width: 768, theme: 'light'},
    {width: 1000, theme: 'dark'},
  ] as const)
    test(`cuts long bank names, stands in for broken logos and flags, and reaches the last of 250 banks at ${width}px in ${theme}`, async ({
      page,
      freshAccount: _account,
    }) => {
      await page.setViewportSize({width, height: 844});
      await storeTheme(page, theme);
      await mockPickerPage(page, {banks: WORST_CASE_BANKS});
      await bankProvider(page, BROKEN_LOGO_URL, (route) => route.fulfill({status: 404, body: ''}));
      await failChunkLoad(page, '**/assets/nl-*.svg');
      await page.goto('/accounts');
      await expectTheme(page, theme);
      await addDataPage(page).openConnect();
      const {banks, country} = parts(page);
      await chooseCountry(page, /^Germany/);
      await expect(banks).toHaveCount(250);
      await expectNoHorizontalOverflow(page);
      const heights = await banks.evaluateAll((rows) => [
        ...new Set(rows.map((row) => Math.round(row.getBoundingClientRect().height))),
      ]);
      expect(heights).toHaveLength(1);
      await expect(banks.filter({hasText: 'Broken Logo Example Bank'})).toContainText('BL');
      await wheelIntoView(page, banks.last());
      await expect(banks.last()).toBeInViewport({ratio: 1});

      await country.click();
      await expect(page.getByRole('option', {name: /Outlying Oceania/})).toContainText('QO');
      await expect(page.getByRole('option', {name: /Netherlands/})).toContainText('NL');
      await expectFlag(page.getByRole('option', {name: /Kosovo/}));
      await expectNoHorizontalOverflow(page);
    });
});
