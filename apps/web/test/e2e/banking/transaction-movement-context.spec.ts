import type {Locator, Page} from '@playwright/test';
import type {
  BankLogo,
  TestBankDataRequest,
  TestBankDataResponse,
  TestBankTransactionInput,
} from '@wisp/contracts';

import {API_URL, APP_ORIGIN_HEADERS, expect, paymentDetails, test} from '../../fixtures';
import {mockApi} from '../../utils/api-mocks';
import {
  animationsSettled,
  boxOf,
  expectNoHorizontalOverflow,
  expectTheme,
  storeTheme,
} from '../../utils/layout';
import {paymentPath} from '../../utils/payment-details';

type BankData = (data: TestBankDataRequest) => Promise<TestBankDataResponse>;

const ALPHA = 'Example Alpha Bank';
const BETA = 'Example Beta Bank';
const BETA_IBAN = 'NL91ABNA0417164300';
const SAVINGS = 'Example Owner Savings';
const ALIAS = 'Example international household spending account';
const RATE = {
  exchangeRate: '1.149876543210000000',
  exchangeRateUnitCurrency: 'EUR',
  exchangeRateType: 'SPOT',
} as const;

const logo = (color: string) =>
  'data:image/svg+xml,' +
  encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" width="40" height="40"><rect width="40" height="40" fill="${color}"/></svg>`,
  );
const logos: Record<string, string> = {[ALPHA]: logo('#808080'), [BETA]: logo('#4080c0')};

const movement = (amount: string, extra: Partial<TestBankTransactionInput> = {}) => ({
  amount,
  bookingDate: '2026-10-14',
  description: 'Example account movement',
  ...extra,
});

async function createExchange(bankData: BankData) {
  const {bankAccounts} = await bankData({
    bankName: ALPHA,
    bankCountry: 'NL',
    accounts: [
      {
        name: 'Example Owner',
        alias: ALIAS,
        transactions: [movement('-80.00', {description: 'Exchanged to USD', ...RATE})],
      },
      {
        name: 'Example Owner',
        details: SAVINGS,
        currency: 'USD',
        transactions: [
          movement('91.99', {description: 'Exchanged to USD', currency: 'USD', ...RATE}),
        ],
      },
    ],
  });
  return {out: bankAccounts[0].transactionIds[0], in: bankAccounts[1].transactionIds[0]};
}

async function createOwnTransfer(
  bankData: BankData,
  rows: Partial<TestBankTransactionInput> = {},
  iban = BETA_IBAN,
): Promise<{out: string; in: string}> {
  const alpha = await bankData({
    bankName: ALPHA,
    bankCountry: 'NL',
    accounts: [
      {
        name: 'Example Owner',
        alias: ALIAS,
        transactions: [movement('-80.00', {counterpartyIban: iban, ...rows})],
      },
    ],
  });
  const beta = await bankData({
    bankName: BETA,
    bankCountry: 'NL',
    accounts: [
      {
        name: 'Example Owner',
        details: SAVINGS,
        iban,
        transactions: [movement('80.00', {bookingDate: rows.bookingDate ?? '2026-10-14'})],
      },
      {name: 'Example Owner Everyday'},
    ],
  });
  return {
    out: alpha.bankAccounts[0].transactionIds[0],
    in: beta.bankAccounts[0].transactionIds[0],
  };
}

async function mockLogos(page: Page) {
  for (const name of [ALPHA, BETA])
    await mockApi<BankLogo>(
      page,
      `**/bank-connections/aspsps/logos/NL/${Buffer.from(name).toString('base64url')}`,
      {url: logos[name]},
    );
}

const movementPanel = (page: Page) =>
  paymentDetails(page).root.getByRole('region', {name: 'Internal movement'});
const ownSide = (panel: Locator) => panel.getByRole('group', {name: /^(From|To): /});
const logoImage = (side: Locator) => side.getByTestId('bank-logo').locator('img');

for (const width of [1440, 768, 390, 320]) {
  test.describe(`account context at ${width}px`, () => {
    test.use({viewport: {width, height: 900}});

    test('an exchange aligns account facts and follows the linked leg', async ({
      page,
      bankData,
    }) => {
      const ids = await createExchange(bankData);
      await mockLogos(page);
      await page.goto(await paymentPath(page, bankData, ids.out));
      const details = paymentDetails(page);
      const panel = movementPanel(page);
      await expect(panel).toBeVisible();
      await expect(panel).toContainText('1 EUR ≈ 1.1499 USD');
      await animationsSettled(details.root);
      const from = ownSide(panel);
      const to = details.otherSide;
      const [fromBox, toBox, section] = await Promise.all([boxOf(from), boxOf(to), boxOf(panel)]);
      expect(toBox.y).toBeGreaterThan(fromBox.y + fromBox.height);
      expect(Math.abs(toBox.x - section.x)).toBeLessThan(1);
      expect(Math.abs(toBox.width - section.width)).toBeLessThan(1);
      await expect(logoImage(from)).toHaveJSProperty('complete', true);
      await expect(logoImage(from)).toHaveAttribute('src', logos[ALPHA]);
      await expect(logoImage(to)).toHaveJSProperty('naturalWidth', 40);
      await expect(from).toHaveAccessibleName(`From: ${ALIAS}`);
      await expect(from.getByText(`From · ${ALPHA} · EUR`, {exact: true})).toBeVisible();
      const toDetails = to.getByText(`To · ${ALPHA} · USD`, {exact: true});
      await expect(to.getByText(SAVINGS, {exact: true})).toBeVisible();
      await expect(toDetails).toBeVisible();
      await expectAligned([
        [from.getByText(ALIAS, {exact: true}), to.getByText(SAVINGS, {exact: true})],
        [from.getByText(`From · ${ALPHA} · EUR`), toDetails],
      ]);
      await expect(from.getByText('-€80.00', {exact: true})).toBeVisible();
      await expect(to).toHaveAccessibleName(`Open the other side: ${SAVINGS}, $91.99`);
      await expect(to).toContainText('$91.99');
      await expectNoHorizontalOverflow(page);
      await to.click();
      await expect(page).toHaveURL(new RegExp(`payment=${ids.in}`));
      await expect(details.amount).toContainText('$91.99');
      await expect(panel).toContainText('1 EUR ≈ 1.1499 USD');
      await details.bankDetails.click();
      await expect(
        details.root.getByText('1 EUR ≈ 1.1499 USD (SPOT)', {exact: true}),
      ).toBeVisible();
    });

    test('an own transfer aligns account facts and follows the linked leg', async ({
      page,
      bankData,
    }) => {
      const ids = await createOwnTransfer(bankData);
      await mockLogos(page);
      await page.goto(await paymentPath(page, bankData, ids.out));
      const details = paymentDetails(page);
      const panel = movementPanel(page);
      await expect(panel.getByRole('heading', {name: 'Own transfer'})).toBeVisible();
      await animationsSettled(details.root);
      const from = ownSide(panel);
      const to = details.otherSide;
      const [fromBox, toBox, section] = await Promise.all([boxOf(from), boxOf(to), boxOf(panel)]);
      expect(toBox.y).toBeGreaterThan(fromBox.y + fromBox.height);
      expect(Math.abs(toBox.x - section.x)).toBeLessThan(1);
      expect(Math.abs(toBox.width - section.width)).toBeLessThan(1);
      await expect(logoImage(from)).toHaveJSProperty('complete', true);
      await expect(logoImage(from)).toHaveAttribute('src', logos[ALPHA]);
      await expect(logoImage(to)).toHaveJSProperty('naturalWidth', 40);
      await expect(logoImage(to)).toHaveAttribute('src', logos[BETA]);
      await expect(from).toHaveAccessibleName(`From: ${ALIAS}`);
      await expect(from.getByText(`From · ${ALPHA} · EUR`, {exact: true})).toBeVisible();
      await expect(to.getByText(SAVINGS, {exact: true})).toBeVisible();
      const toDetails = to.getByText(`To · ${BETA} · EUR`, {exact: true});
      await expect(toDetails).toBeVisible();
      await expectAligned([
        [from.getByText(ALIAS, {exact: true}), to.getByText(SAVINGS, {exact: true})],
        [from.getByText(`From · ${ALPHA} · EUR`), toDetails],
      ]);
      await expect(panel.getByText(/€80\.00$/)).toHaveCount(0);
      await expect(to).toHaveAccessibleName(`Open the other side: ${SAVINGS}, €80.00`);
      await expectNoHorizontalOverflow(page);
      await to.click();
      await expect(page).toHaveURL(new RegExp(`payment=${ids.in}`));
      await expect(details.amount).toContainText('€80.00');
    });
  });
}

async function expectAligned(pairs: Array<[Locator, Locator]>) {
  for (const [top, bottom] of pairs) {
    const [topBox, bottomBox] = await Promise.all([boxOf(top), boxOf(bottom)]);
    expect(Math.abs(topBox.x - bottomBox.x)).toBeLessThan(1);
    expect(topBox.height).toBeLessThan(24);
  }
}

function recordSaves(page: Page) {
  const saves: unknown[] = [];
  page.on('request', (request) => {
    const path = new URL(request.url()).pathname;
    if (
      request.method() === 'PATCH' &&
      /\/bank-transactions\/[^/]+\/(own-transfer|left-out-of-totals)$/.test(path)
    )
      saves.push(request.postDataJSON());
  });
  return saves;
}

async function setOverride(page: Page, id: string, override: 'MARKED' | 'UNMARKED') {
  const response = await page.request.patch(`${API_URL}/bank-transactions/${id}/own-transfer`, {
    data: {override},
    headers: APP_ORIGIN_HEADERS,
  });
  expect(response.status()).toBe(200);
}

test.describe('the Own transfer switch', () => {
  test.use({viewport: {width: 1440, height: 900}});

  test('is one line whoever decided, hides Leave out of totals on an own transfer unless it is left out, and saves a tap anywhere on its row', async ({
    page,
    bankData,
  }) => {
    test.slow();
    const paired = await createOwnTransfer(bankData);
    const {bankAccounts} = await bankData({
      accounts: [
        {
          transactions: ['Example marked', 'Example unmarked', 'Example plain'].map(
            (description, index) => ({
              amount: '-80.00',
              bookingDate: `2026-10-0${index + 1}`,
              description,
            }),
          ),
        },
      ],
    });
    const [marked, unmarked, plain] = bankAccounts[0].transactionIds;
    await setOverride(page, marked, 'MARKED');
    await setOverride(page, unmarked, 'UNMARKED');
    const details = paymentDetails(page);
    const toggle = details.ownTransfer;
    const setting = details.ownTransferSetting;
    for (const {id, ownTransfer, leaveOut} of [
      {id: marked, ownTransfer: true, leaveOut: 0},
      {id: unmarked, ownTransfer: false, leaveOut: 1},
      {id: paired.out, ownTransfer: true, leaveOut: 0},
      {id: plain, ownTransfer: false, leaveOut: 1},
    ]) {
      await page.goto(await paymentPath(page, bankData, id));
      await expect(toggle).toBeChecked({checked: ownTransfer});
      await expect(setting).toHaveText('Own transfer');
      await expect(details.leaveOut).toHaveCount(leaveOut);
    }
    await expect(details.leftOutSetting).toHaveText('Leave out of totals');

    const saves = recordSaves(page);
    await setting.click({position: {x: 8, y: 8}});
    await expect(toggle).toBeChecked();
    await expect(setting).toHaveText('Own transfer');
    expect(saves).toEqual([{override: 'MARKED'}]);
    await expect(details.root.getByRole('region', {name: 'Internal movement'})).toBeVisible();
    await expect(details.category).toHaveCount(0);
    await expect(details.leaveOut).toHaveCount(0);

    await toggle.click();
    await expect(toggle).not.toBeChecked();
    expect(saves).toEqual([{override: 'MARKED'}, {override: 'UNMARKED'}]);
    await expect(details.category).toBeVisible();
    await expect(details.leftOutSetting).toHaveText('Leave out of totals');

    const leftOut = await createOwnTransfer(
      bankData,
      {bookingDate: '2026-10-20', leftOutOfTotals: true},
      'DE89370400440532013000',
    );
    await page.goto(await paymentPath(page, bankData, leftOut.out));
    await expect(details.otherSide).toBeVisible();
    await expect(details.leaveOut).toBeChecked();
    await expect(details.leftOutSetting).toHaveText('Leave out of totals');
    await details.leaveOut.click();
    await expect(details.leaveOut).toHaveCount(0);
    expect(saves).toEqual([{override: 'MARKED'}, {override: 'UNMARKED'}, {leftOutOfTotals: false}]);
  });
});

for (const theme of ['light', 'dark'] as const) {
  test.describe(`a currency exchange at its worst on a 320px phone in ${theme}`, () => {
    test.use({viewport: {width: 320, height: 800}});

    test('keeps unbreakable account names, large amounts and its properties inside the sheet', async ({
      page,
      bankData,
    }) => {
      await storeTheme(page, theme);
      const {bankAccounts} = await bankData({
        bankName: 'ExampleInternationalCooperativeBankNameWithoutAnySpaces',
        accounts: [
          {
            alias: 'ExampleUnbreakableTravelAccountNameWithoutAnySpacesAtAll',
            transactions: [
              movement('-12345678.90', {
                description: 'Exchanged to USD',
                counterpartyName:
                  'EXAMPLEEXCHANGE/REF/2026-000123456789/EXAMPLECURRENCYCONVERSIONSERVICE',
                note: 'ExampleUnbreakableNoteWithoutAnySpacesAtAllThatGoesOnAndOnAndOnAndOn',
                ...RATE,
              }),
            ],
          },
          {
            currency: 'USD',
            transactions: [
              movement('14196006.33', {
                description: 'Exchanged to USD',
                currency: 'USD',
                ...RATE,
              }),
            ],
          },
        ],
      });
      await page.goto(await paymentPath(page, bankData, bankAccounts[0].transactionIds[0]));
      await expectTheme(page, theme);

      const details = paymentDetails(page);
      const panel = movementPanel(page);
      await expect(panel.getByRole('heading', {name: 'One currency to another'})).toBeVisible();
      await expect(details.amount).toHaveText('-€12,345,678.90');
      const amounts = [
        ownSide(panel).getByText('-€12,345,678.90', {exact: true}),
        details.otherSide.getByText('+$14,196,006.33', {exact: true}),
      ];
      for (const amount of amounts) await expect(amount).toBeVisible();
      for (const term of ['Date', 'Type', 'Note', 'Tags'])
        await expect(details.root.getByRole('term').getByText(term, {exact: true})).toBeVisible();
      await expect(details.leaveOut).toHaveCount(0);
      await expect(details.property('Type').getByRole('definition')).toHaveText(
        'Currency exchange',
      );
      await details.bankDetails.click();
      await animationsSettled(details.root);
      const spill = await details.root.evaluate((root) => {
        const {left, right} = root.getBoundingClientRect();
        return [...root.querySelectorAll('*')]
          .filter((node) => {
            const box = node.getBoundingClientRect();
            return (
              box.width > 0 &&
              (box.left < left - 1 ||
                box.right > right + 1 ||
                (node.childElementCount === 0 &&
                  node.clientWidth > 0 &&
                  getComputedStyle(node).overflowX === 'visible' &&
                  node.scrollWidth > node.clientWidth + 1))
            );
          })
          .map((node) => node.textContent?.slice(0, 40));
      });
      expect(spill).toEqual([]);
      for (const amount of amounts)
        expect(await amount.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(
          true,
        );
      await expectNoHorizontalOverflow(page);
    });
  });
}
