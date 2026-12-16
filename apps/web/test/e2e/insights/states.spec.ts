import {createAccount} from '../../data/account.data';
import {HOME_CONNECTION, homeHistory, mockSyntheticHome} from '../../data/home-history.data';
import {API_URL, expect, test} from '../../fixtures';
import {SETTLED_REPORTING_CURRENCY, fulfillJson, mockJson} from '../../utils/api-mocks';
import {expectNoHorizontalOverflow} from '../../utils/layout';

// Every response is synthetic: these checks never read or mutate a shared API stack.
test.use({
  storageState: {cookies: [], origins: []},
  serviceWorkers: 'block',
  timezoneId: 'Europe/Amsterdam',
});

test('Insights asks for a statement file before there is any data, at 320px', async ({page}) => {
  await page.setViewportSize({width: 320, height: 700});
  await mockJson(page, '**/accounts/me', createAccount({bankSyncEnabled: false}));
  await mockJson(page, `${API_URL}/bank-imports`, {imports: [], mapper: false});
  await page.goto('/insights');

  await expect(
    page.getByRole('heading', {name: 'See where your money goes, from one bank statement'}),
  ).toBeVisible();
  await expect(page.getByText(/sync|Connect/)).toHaveCount(0);
  await expect(
    page.getByRole('region', {name: 'What fills in here'}).getByRole('listitem'),
  ).toHaveCount(3);
  await expectNoHorizontalOverflow(page);
  await page.getByRole('main').getByRole('button', {name: 'Choose your bank'}).click();
  await expect(
    page.getByTestId('add-data-sheet').getByRole('heading', {name: 'Which bank is the file from?'}),
  ).toBeVisible();
});

test('a bank’s first fetch shows a message over still rows until its transactions arrive', async ({
  page,
}) => {
  let fetched = false;
  const {flow, trend} = homeHistory();
  await mockSyntheticHome(page, {
    connections: () => [
      fetched ? HOME_CONNECTION : {...HOME_CONNECTION, lastSyncedAt: null, syncStatus: 'RUNNING'},
    ],
  });
  for (const [path, answer] of [
    ['balance-trend', trend],
    ['cash-flow', flow],
  ] as const)
    await page.route(`**/bank-transactions/${path}?**`, (route) =>
      fetched ? route.fallback() : fulfillJson(route, {...answer, baseCurrency: null, periods: []}),
    );
  await page.goto('/insights');
  await expect(page.getByRole('region', {name: 'Your data is on its way'})).toContainText(
    'Example Bank is sending your transactions.',
  );
  await expect(page.getByRole('region', {name: 'By category'})).toBeVisible();
  await expect(page.getByTestId('spending-figure')).toHaveCount(0);

  fetched = true;
  await page.reload();
  await expect(page.getByTestId('spending-figure')).toContainText('€1,200');
});

for (const {state, settings, says} of [
  {
    state: 'a main currency has to be chosen',
    settings: {currency: null, setupRequired: true, connectedCurrencies: ['EUR', 'USD']},
    says: 'Which currency should Wisp use for totals?',
  },
  {
    state: 'amounts are being converted',
    settings: {currency: 'EUR', recalculating: true},
    says: 'Recalculating totals in EUR',
  },
])
  test(`while ${state}, Insights says so and shows no figure`, async ({page}) => {
    await mockSyntheticHome(page);
    await page.route('**/bank-transactions/period-spending?**', (route) =>
      fulfillJson(route, {
        ...homeHistory().periodSpendingOf('month', '2026-11-01', '2026-11-05'),
        baseCurrency: null,
      }),
    );
    let release!: () => void;
    const held = new Promise<void>((resolve) => (release = resolve));
    await page.route('**/reporting-currency', async (route) => {
      await held;
      return fulfillJson(route, {...SETTLED_REPORTING_CURRENCY, ...settings});
    });
    try {
      // A total that names no currency waits for the settings, under headings that stand already.
      const answered = page.waitForResponse('**/bank-transactions/period-spending?**');
      await page.goto('/insights');
      await (await answered).finished();
      await expect(page.getByRole('region', {name: 'By category'})).toBeVisible();
      await expect(page.getByRole('main')).not.toContainText('1,200');
    } finally {
      release();
    }
    await expect(page.getByRole('heading', {name: says})).toBeVisible();
    await expect(page.getByRole('main')).not.toContainText(/€\d/);
  });
