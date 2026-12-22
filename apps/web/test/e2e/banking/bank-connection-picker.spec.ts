import type {Locator, Page} from '@playwright/test';
import type {
  BankConnectionAspsp,
  BankConnectionAuthorizationResponse,
  BankLogo,
  TestBankDataRequest,
  TestBankDataResponse,
} from '@wisp/contracts';

import {addDataSheet, expect, sidebar, test} from '../../fixtures';
import {
  bankProvider,
  failChunkLoad,
  fulfillError,
  fulfillJson,
  holdRequests,
  mockApi,
  rateLimited,
  routeBankConnectionsApi,
} from '../../utils/api-mocks';
import {expectBankConnectionLine} from '../../utils/bank-connections';
import {
  boxOf,
  expectNoHorizontalOverflow,
  expectTheme,
  storeTheme,
  wheelIntoView,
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

async function expectNothingFocused(picker: Locator) {
  expect(await picker.evaluate((element) => element.ownerDocument.activeElement?.tagName)).not.toBe(
    'INPUT',
  );
  await expect(picker.locator(':focus-visible')).toHaveCount(0);
}

async function expectListRows(picker: Locator) {
  const rows = picker.getByRole('list').getByRole('button');
  const heights = await rows.evaluateAll((elements) => [
    ...new Set(elements.map((element) => Math.round(element.getBoundingClientRect().height))),
  ]);
  expect(heights).toEqual([56]);
  const scrollbar = picker.locator('[data-orientation="vertical"]');
  await expect(scrollbar).toBeVisible();
  const [bar, row] = await Promise.all([boxOf(scrollbar), boxOf(rows.first())]);
  expect(bar.x - (row.x + row.width)).toBeGreaterThanOrEqual(10);
}

async function expectFlag(scope: Locator) {
  const flag = scope.locator('img');
  await expect(flag).toBeVisible();
  await expect
    .poll(() => flag.evaluate((image: HTMLImageElement) => image.naturalWidth))
    .toBeGreaterThan(0);
  const tile = flag.locator('..');
  expect(await boxOf(tile)).toMatchObject({width: 28, height: 21});
  expect(
    parseFloat(await tile.evaluate((element) => getComputedStyle(element).borderTopLeftRadius)),
  ).toBeGreaterThan(0);
}

const sheetHeight = async (picker: Locator) => Math.round((await boxOf(picker)).height);

async function expectCenteredLogo(slot: Locator) {
  const image = slot.locator('img:visible');
  await expect(image).toHaveJSProperty('complete', true);
  await expect(image).toHaveJSProperty('naturalWidth', 40);
  const [frame, ink] = await Promise.all([boxOf(slot), boxOf(image)]);
  expect(ink.width).toBeLessThan(frame.width / 2);
  expect(
    Math.abs(ink.x - frame.x - (frame.x + frame.width - ink.x - ink.width)),
  ).toBeLessThanOrEqual(1);
  expect(
    Math.abs(ink.y - frame.y - (frame.y + frame.height - ink.y - ink.height)),
  ).toBeLessThanOrEqual(1);
}

test.describe('Connect a bank', () => {
  for (const width of [1440, 390, 320]) {
    test.describe(`connecting a bank at ${width}px`, () => {
      test.use({viewport: {width, height: 700}});

      test("lists the likely country's banks where the loading sheet showed them, with framed wordmarks in both themes and logos loaded as they scroll in", async ({
        page,
        bankData,
      }) => {
        await connectedIn(bankData, ['NL']);
        await mockPickerPage(page);
        const metadataRequests: string[] = [];
        page.on('request', (request) => {
          if (
            /\/bank-connections\/aspsps\/logos\/NL\/region-[^/]*$/.test(
              new URL(request.url()).pathname,
            )
          )
            metadataRequests.push(request.url());
        });
        const releaseBanks = await holdRequests(page, '**/bank-connections/aspsps');

        let picker!: Locator;
        let skeletonBoxes!: Awaited<ReturnType<typeof boxOf>>[];
        let height!: number;
        try {
          await page.goto('/accounts');
          picker = await addDataSheet(page).openConnect();
          await expect.poll(() => releaseBanks.held.length).toBe(1);
          expect(await picker.getByRole('status').ariaSnapshot()).toBe('- status: Loading banks…');
          const skeleton = picker.getByTestId('bank-step-skeleton');
          await expect(skeleton.locator('li')).not.toHaveCount(0);
          skeletonBoxes = await Promise.all([
            boxOf(skeleton.locator(':scope > div').first()),
            boxOf(skeleton.locator('input')),
            boxOf(skeleton.locator('li').first()),
          ]);
          height = await sheetHeight(picker);
        } finally {
          releaseBanks();
        }
        const [skeletonCountry, skeletonSearch, skeletonRow] = skeletonBoxes;
        const country = picker.getByRole('button', {name: /Change$/});
        await expect(country).toHaveText('NetherlandsChange');
        await expectFlag(country);
        expect(await sheetHeight(picker)).toBe(height);
        await expectNothingFocused(picker);
        const search = picker.getByRole('searchbox', {name: 'Search banks in Netherlands'});
        await expect(search).toHaveAttribute('placeholder', 'Search 15 banks');
        await expectListRows(picker);
        expect(await boxOf(country)).toEqual(skeletonCountry);
        expect(await boxOf(search)).toEqual(skeletonSearch);
        expect(await boxOf(picker.getByRole('list').getByRole('button').first())).toEqual(
          skeletonRow,
        );
        expect(releaseBanks.held).toHaveLength(1);
        await expect(picker.getByTestId('bank-wordmark').first()).toBeVisible();
        expect(await boxOf(picker.getByTestId('bank-wordmark').first())).toMatchObject({
          width: 112,
          height: 36,
        });

        const exampleLogo = picker
          .getByRole('button', {name: 'Example Bank', exact: true})
          .getByTestId('bank-wordmark');
        await expect(exampleLogo.locator('img:visible')).toHaveAttribute(
          'src',
          /example-bank-light.svg$/,
        );
        const wordmarks = picker.getByTestId('bank-wordmark');
        const shown = await wordmarks.count();
        for (const [theme, background] of [
          ['light', 'rgb(255, 255, 255)'],
          ['dark', 'rgb(239, 239, 241)'],
        ]) {
          await page.evaluate(
            (value) => document.documentElement.classList.toggle('dark', value === 'dark'),
            theme,
          );
          await expect
            .poll(() =>
              wordmarks.evaluateAll((slots) =>
                slots.map((slot) => {
                  const style = getComputedStyle(slot);
                  return [style.backgroundColor, style.borderTopWidth, style.borderTopColor];
                }),
              ),
            )
            .toEqual(Array.from({length: shown}, () => [background, '1px', 'rgb(212, 212, 217)']));
          await expectCenteredLogo(exampleLogo);
        }
        await page.evaluate(() => document.documentElement.classList.remove('dark'));

        expect(metadataRequests.length).toBeLessThan(12);
        await wheelIntoView(
          page,
          picker.getByRole('button', {name: 'Example Regional Bank 12', exact: true}),
        );
        await expect
          .poll(() => metadataRequests.some((url) => url.endsWith('/region-11')))
          .toBe(true);
      });

      test.describe('in en-NL', () => {
        test.use({locale: 'en-NL'});

        test("finds a country's bank by its name without accents, and says when no bank has the name", async ({
          page,
          freshAccount: _account,
        }) => {
          await mockPickerPage(page);
          await page.goto('/accounts');
          const picker = await addDataSheet(page).openConnect();
          const search = picker.getByRole('searchbox', {name: 'Search banks in Netherlands'});
          await search.fill('ornskold');
          const found = picker.getByRole('list').getByRole('button');
          await expect(found).toHaveCount(1);
          await expect(found).toHaveAccessibleName('Örnsköld Example Bank');
          await search.fill('Example Credit');
          await expect(
            picker.getByText('No bank called "Example Credit" in Netherlands'),
          ).toBeVisible();
        });

        test('after a bank search, connects a bank in a country picked from the country list, in a sheet that keeps its height, and keeps that country through Back', async ({
          page,
          freshAccount: _account,
        }) => {
          const authorizations = await mockPickerPage(page);
          const releaseAuthorization = await holdRequests(page, '**/bank-connections/authorize');
          await page.goto('/accounts');
          const picker = await addDataSheet(page).openConnect();
          const country = picker.getByRole('button', {name: /Change$/});
          await expect(country).toHaveText('NetherlandsChange');
          await expectListRows(picker);
          const height = await sheetHeight(picker);
          const search = picker.getByRole('searchbox', {name: 'Search banks in Netherlands'});
          await search.fill('savings');
          await expect(picker.getByRole('list').getByRole('button')).toHaveCount(1);
          await search.fill('');

          await country.click();
          await expect(picker.getByRole('heading', {name: 'Choose a country'})).toBeVisible();
          expect(await sheetHeight(picker)).toBe(height);
          await expectNothingFocused(picker);
          const countries = picker.getByRole('list').getByRole('button');
          await expect(countries).toHaveText([
            'Austria1 bank',
            'Finland2 banks',
            'Germany1 bank',
            'Netherlands15 banks',
          ]);
          await expect(countries.filter({hasText: 'Netherlands'})).toHaveAttribute(
            'aria-current',
            'true',
          );
          for (const row of await countries.all()) await expectFlag(row);
          await picker.getByRole('searchbox', {name: 'Search countries'}).fill('fin');
          await expect(countries).toHaveText(['Finland2 banks']);
          await countries.first().click();

          await expect(country).toHaveText('FinlandChange');
          expect(await sheetHeight(picker)).toBe(height);
          await expectNothingFocused(picker);
          const banks = picker.getByRole('list').getByRole('button');
          const finnish = picker.getByRole('button', {name: 'Esimerkki Pankki', exact: true});
          await expect(banks).toHaveCount(2);
          await finnish.click();
          await expect(
            picker.getByRole('heading', {name: 'Connect Esimerkki Pankki'}),
          ).toBeVisible();
          await picker.getByRole('button', {name: 'Back'}).click();
          await expect(country).toHaveText('FinlandChange');
          await expect(banks).toHaveCount(2);
          await finnish.click();

          await expectBankConnectionLine(picker);
          const confirm = picker.getByRole('button', {name: /^(Continue to|Taking you to) /});
          await expect(confirm).toHaveText('Continue to Esimerkki Pankki');
          try {
            await confirm.click();
            await expect(confirm).toBeDisabled();
            await expect(confirm).toHaveText('Taking you to Esimerkki Pankki…');
          } finally {
            releaseAuthorization();
          }
          await expect(page).toHaveURL(AUTHORIZATION_URL);
          expect(authorizations).toEqual([{aspspName: 'Esimerkki Pankki', aspspCountry: 'FI'}]);
        });
      });

      test.describe('in en-FI', () => {
        test.use({locale: 'en-FI'});

        test("shows a bank's confirmation step with its framed wordmark in both themes, in a sheet that keeps its height", async ({
          page,
          freshAccount: _account,
        }) => {
          await mockPickerPage(page);
          await page.goto('/accounts');
          const picker = await addDataSheet(page).openConnect();
          const country = picker.getByRole('button', {name: /Change$/});
          await expect(country).toHaveText('FinlandChange');
          await expect(picker.getByRole('list').getByRole('button')).toHaveCount(2);
          const height = await sheetHeight(picker);
          await picker.getByRole('button', {name: 'Esimerkki Pankki', exact: true}).click();

          await expect(
            picker.getByRole('heading', {name: 'Connect Esimerkki Pankki'}),
          ).toBeVisible();
          expect(await sheetHeight(picker)).toBe(height);
          await expectNothingFocused(picker);
          expect(await boxOf(picker.getByTestId('bank-wordmark'))).toMatchObject({
            width: 192,
            height: 56,
          });
          for (const theme of ['light', 'dark']) {
            await page.evaluate(
              (value) => document.documentElement.classList.toggle('dark', value === 'dark'),
              theme,
            );
            const slot = picker.getByTestId('bank-wordmark');
            await expect(slot).toHaveCSS(
              'background-color',
              theme === 'light' ? 'rgb(255, 255, 255)' : 'rgb(239, 239, 241)',
            );
            await expect(slot).toHaveCSS('border-top-width', '1px');
            await expect(slot).toHaveCSS('border-top-color', 'rgb(212, 212, 217)');
            await expectCenteredLogo(slot);
          }
          await page.evaluate(() => document.documentElement.classList.remove('dark'));
          await expect(picker.getByText('Finland', {exact: true})).toBeVisible();
          await expect(
            picker.getByText('You approve access at Esimerkki Pankki, then come back here.'),
          ).toBeVisible();
        });
      });
    });
  }

  for (const {name, locale, connections, expected, placeholder} of [
    {
      name: 'the country of most connected banks',
      locale: 'en-NL',
      connections: ['DE', 'DE', 'NL'],
      expected: 'Germany',
      placeholder: 'Search 1 bank',
    },
    {
      name: "the browser's region without connected banks",
      locale: 'en-FI',
      connections: [],
      expected: 'Finland',
      placeholder: 'Search 2 banks',
    },
    {
      name: 'the first country when the browser region has no banks',
      locale: 'en-US',
      connections: [],
      expected: 'Austria',
      placeholder: 'Search 1 bank',
    },
  ]) {
    test.describe(`in ${locale}`, () => {
      test.use({locale});

      test(`starts with ${name}`, async ({page, bankData}) => {
        await connectedIn(bankData, connections);
        await mockPickerPage(page);
        await page.goto('/accounts');
        const picker = await addDataSheet(page).openConnect();
        await expect(picker.getByRole('button', {name: /Change$/})).toHaveText(`${expected}Change`);
        await expect(picker.getByRole('searchbox')).toHaveAttribute('placeholder', placeholder);
      });
    });
  }

  test.describe('in en-NL', () => {
    test.use({locale: 'en-NL'});

    test('keeps the country the user started in when connected banks load later', async ({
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
        await page.goto('/accounts');
        const picker = await addDataSheet(page).openConnect();
        const country = picker.getByRole('button', {name: /Change$/});
        await expect(country).toHaveText('NetherlandsChange');
        const search = picker.getByRole('searchbox', {name: 'Search banks in Netherlands'});
        await search.fill('savings');

        const loaded = page.waitForResponse((response) =>
          response.url().endsWith('/bank-connections'),
        );
        releaseConnections();
        await loaded;
        await expect(page.getByText('Example DE Bank').first()).toBeVisible();
        await expect(country).toHaveText('NetherlandsChange');
        await expect(search).toHaveValue('savings');
      } finally {
        releaseConnections();
      }
    });
  });

  test('closing the sheet starts nothing, and reopening starts at the bank list in the chosen country', async ({
    page,
    bankData,
  }) => {
    await connectedIn(bankData, ['NL']);
    const authorizations = await mockPickerPage(page);
    await page.goto('/accounts');
    const trigger = sidebar(page).addData;
    const picker = await addDataSheet(page).openConnect();
    await picker.getByRole('button', {name: /Change$/}).click();
    await picker.getByRole('button', {name: /^Finland/}).click();
    await picker.getByRole('button', {name: 'Demo Pankki', exact: true}).click();
    await expect(picker.getByRole('heading', {name: 'Connect Demo Pankki'})).toBeVisible();

    await routeBankConnectionsApi(page, (route) => fulfillError(route, 500));
    const refreshed = page.waitForResponse(
      (response) => response.url().endsWith('/bank-connections') && response.status() === 500,
    );
    await page.evaluate(() => window.dispatchEvent(new Event('visibilitychange')));
    await refreshed;
    // Radix: an open sheet hides the page from the accessibility tree.
    await expect(page.getByText("Couldn't load accounts")).toBeVisible();
    await expect(picker.getByRole('heading', {name: 'Connect Demo Pankki'})).toBeVisible();

    await page.keyboard.press('Escape');
    await expect(picker).toBeHidden();
    await expect(trigger).toBeFocused();

    await addDataSheet(page).openConnect();
    await expect(picker.getByRole('heading').first()).toHaveText('Connect a bank');
    await expect(picker.getByRole('button', {name: /Change$/})).toHaveText('FinlandChange');
    expect(authorizations).toEqual([]);
  });

  test('offers a retry when the bank list cannot load', async ({page, bankData}) => {
    await connectedIn(bankData, ['NL']);
    await mockPickerPage(page);
    let available = false;
    await rateLimited(page, '**/bank-connections/aspsps', {when: () => !available});
    await page.goto('/accounts');
    const picker = await addDataSheet(page).openConnect();
    const alert = picker.getByRole('alert');
    await expect(alert.getByRole('heading')).toHaveText("Couldn't load banks");
    await expect(alert).toContainText('Too many requests for now. Try again in about 30 seconds.');
    await expect(alert).toContainText(/429 · \d{2}:\d{2}/);
    expect(await countAfterToasts(page, page.getByText(/Too many requests/))).toBe(1);
    const height = await sheetHeight(picker);

    available = true;
    await alert.getByRole('button', {name: 'Try again'}).click();
    await expect(picker.getByRole('button', {name: /Change$/})).toHaveText('NetherlandsChange');
    expect(await sheetHeight(picker)).toBe(height);
  });

  test('counts one country in the singular', async ({page, freshAccount: _account}) => {
    await mockPickerPage(page, {banks: [{name: 'Beispielbank', country: 'DE'}]});
    await page.goto('/accounts');
    const picker = await addDataSheet(page).openConnect();
    await picker.getByRole('button', {name: /Change$/}).click();
    await expect(picker.getByRole('searchbox', {name: 'Search countries'})).toHaveAttribute(
      'placeholder',
      'Search 1 country',
    );
  });

  test('says so when the provider offers no banks', async ({page, freshAccount: _account}) => {
    await mockPickerPage(page, {banks: []});
    await page.goto('/accounts');
    const picker = await addDataSheet(page).openConnect();
    await expect(picker.getByText('No banks are available to connect right now.')).toBeVisible();
    await expect(picker.getByRole('status')).toHaveCount(0);
  });

  test.describe('on a touch phone', () => {
    test.use({viewport: {width: 390, height: 844}, hasTouch: true, isMobile: true});

    test('a finger scrolls the bank list and leaves the drawer in place', async ({
      page,
      browserName,
      freshAccount: _account,
    }) => {
      test.skip(browserName !== 'chromium', 'Touch gestures are sent with Chromium DevTools.');
      await mockPickerPage(page, {banks: WORST_CASE_BANKS});
      await page.goto('/accounts');
      const picker = await addDataSheet(page).openConnect();
      await expect(picker.getByRole('button', {name: /Change$/})).toHaveText('GermanyChange');
      const viewport = picker.locator('[data-radix-scroll-area-viewport]');
      const [list, sheet] = await Promise.all([boxOf(viewport), boxOf(picker)]);

      const cdp = await page.context().newCDPSession(page);
      const x = list.x + list.width / 2;
      const [from, to] = [list.y + list.height - 40, list.y + 40];
      await cdp.send('Input.dispatchTouchEvent', {type: 'touchStart', touchPoints: [{x, y: from}]});
      for (let step = 1; step <= 10; step++) {
        await cdp.send('Input.dispatchTouchEvent', {
          type: 'touchMove',
          touchPoints: [{x, y: from + ((to - from) * step) / 10}],
        });
        await page.evaluate(() => new Promise(requestAnimationFrame));
      }
      await cdp.send('Input.dispatchTouchEvent', {type: 'touchEnd', touchPoints: []});

      await expect
        .poll(() => viewport.evaluate((element) => element.scrollTop))
        .toBeGreaterThan(200);
      expect((await boxOf(picker)).y).toBe(sheet.y);
    });
  });

  for (const {width, theme} of [
    {width: 1440, theme: 'light'},
    {width: 390, theme: 'dark'},
    {width: 320, theme: 'light'},
    {width: 320, theme: 'dark'},
    {width: 768, theme: 'light'},
    {width: 1024, theme: 'dark'},
    {width: 1280, theme: 'light'},
  ] as const) {
    const openWorstCasePicker = async (page: Page) => {
      await page.setViewportSize({width, height: 844});
      await storeTheme(page, theme);
      await mockPickerPage(page, {banks: WORST_CASE_BANKS});
      await bankProvider(page, BROKEN_LOGO_URL, (route) => route.fulfill({status: 404, body: ''}));
      await failChunkLoad(page, '**/assets/nl-*.svg');
      await page.goto('/accounts');
      await expectTheme(page, theme);
      const picker = await addDataSheet(page).openConnect();
      const country = picker.getByRole('button', {name: /Change$/});
      await expect(country).toHaveText('GermanyChange');
      return {
        picker,
        country,
        rows: picker.getByRole('list').getByRole('button'),
        height: await sheetHeight(picker),
        pickerBox: await boxOf(picker),
      };
    };

    test(`keeps worst-case banks inside the sheet as the list scrolls at ${width}px in ${theme}`, async ({
      page,
      freshAccount: _account,
    }) => {
      const {picker, rows, height, pickerBox} = await openWorstCasePicker(page);
      await expectNoHorizontalOverflow(page);
      await expectListRows(picker);

      for (const name of [LONG_NAME, UNBROKEN_NAME, 'Q', 'Broken Logo Example Bank']) {
        const row = rows.filter({hasText: name});
        const [plate, label, chevron] = await Promise.all([
          boxOf(row.locator('xpath=./span[1]')),
          boxOf(row.locator('xpath=./span[2]')),
          boxOf(row.locator('svg').last()),
        ]);
        expect(plate).toMatchObject({width: 112, height: 36});
        expect(label.x + label.width).toBeLessThanOrEqual(chevron.x);
        expect(chevron.x + chevron.width).toBeLessThanOrEqual(pickerBox.x + pickerBox.width);
      }
      await expect(rows.filter({hasText: 'Broken Logo Example Bank'})).toContainText('BL');
      await expect(rows.filter({hasText: /^Q/})).toContainText('Q');

      const last = rows.filter({hasText: 'Example Regional Bank 246'});
      await rows.first().hover();
      await page.mouse.wheel(0, 20_000);
      await expect(last).toBeInViewport({ratio: 1});
      expect(await sheetHeight(picker)).toBe(height);
    });

    test(`keeps worst-case countries inside the sheet at ${width}px in ${theme}`, async ({
      page,
      freshAccount: _account,
    }) => {
      const {picker, country, rows, height} = await openWorstCasePicker(page);

      await country.click();
      const countries = picker.getByRole('list');
      for (const name of [/^Germany/, /^Kosovo/, /^Switzerland/])
        await expectFlag(countries.getByRole('button', {name}));
      for (const [name, code] of [
        [/^Outlying Oceania/, 'QO'],
        [/^Netherlands/, 'NL'],
      ] as const)
        expect(
          await boxOf(countries.getByRole('button', {name}).getByText(code, {exact: true})),
        ).toMatchObject({width: 28, height: 21});
      await expectNoHorizontalOverflow(page);
      expect(await sheetHeight(picker)).toBe(height);
      await picker.getByRole('button', {name: /^Germany/}).click();
      await expect(rows.filter({hasText: LONG_NAME})).toBeVisible();
    });

    test(`keeps a worst-case bank's confirmation inside the sheet at ${width}px in ${theme}`, async ({
      page,
      freshAccount: _account,
    }) => {
      const {picker, rows, height, pickerBox} = await openWorstCasePicker(page);
      await rows.filter({hasText: LONG_NAME}).click();
      const confirm = picker.getByRole('button', {name: /^Continue to /});
      await expect(confirm).toBeVisible();
      await expectNoHorizontalOverflow(page);
      expect(await sheetHeight(picker)).toBe(height);
      const confirmBox = await boxOf(confirm);
      expect(confirmBox.x).toBeGreaterThanOrEqual(pickerBox.x + 16);
      expect(confirmBox.x + confirmBox.width).toBeLessThanOrEqual(
        pickerBox.x + pickerBox.width - 16,
      );
      await expect(confirm).toBeInViewport({ratio: 1});
      const title = picker.getByRole('heading', {name: `Connect ${LONG_NAME}`});
      const titleBox = await boxOf(title);
      expect(titleBox.x + titleBox.width).toBeLessThanOrEqual(pickerBox.x + pickerBox.width - 16);
      for (const close of await picker
        .getByRole('button', {name: 'Close'})
        .filter({visible: true})
        .all())
        expect(titleBox.x + titleBox.width).toBeLessThanOrEqual((await boxOf(close)).x);

      await picker.getByRole('button', {name: 'Back'}).click();
      await rows.filter({hasText: UNBROKEN_NAME}).click();
      await expect(confirm).toHaveText(`Continue to ${UNBROKEN_NAME}`);
      for (const element of [confirm, picker.getByText(`You approve access at ${UNBROKEN_NAME}`)]) {
        const box = await boxOf(element);
        expect(box.x + box.width).toBeLessThanOrEqual(pickerBox.x + pickerBox.width - 16);
        expect(await element.evaluate((node) => node.scrollWidth <= node.clientWidth)).toBe(true);
      }
      expect(await sheetHeight(picker)).toBe(height);
    });
  }
});
