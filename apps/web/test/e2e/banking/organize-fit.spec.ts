import type {Locator, Page} from '@playwright/test';
import type {TestBankDataRequest} from '@wisp/contracts';
import {
  type BankTransactionBreakdown,
  type BankTransactionTotals,
  TAG_COLORS,
  TAG_NAME_MAX_LENGTH,
  type TagWithCount,
} from '@wisp/contracts';

import {paid} from '../../data/home-bank-data.data';
import {API_URL, expect, organizeSheet, test} from '../../fixtures';
import {
  errorReply,
  fulfillError,
  fulfillJson,
  holdRequests,
  mockApi,
  worstCaseReply,
} from '../../utils/api-mocks';
import {pastTheRetries, pauseInstalledClock} from '../../utils/clock';
import {
  animationsSettled,
  boxOf,
  expectNoHorizontalOverflow,
  expectPressableAcross44px,
  expectTheme,
  layoutShifts,
  lineCount,
  outside,
  setTextSize,
  storeTheme,
} from '../../utils/layout';
import {slowStepsBack} from '../../utils/slow-history';
import {countAfterToasts, toasts} from '../../utils/toasts';

test.use({serviceWorkers: 'block'});

const NAME_TAKEN = {
  status: 409,
  body: {statusCode: 409, code: 'tag_name_taken', message: 'Synthetic failure'},
};

const BOTH = `${API_URL}/bank-transactions/totals?**`;

const WORST_TAGS: TagWithCount[] = [
  'W'.repeat(TAG_NAME_MAX_LENGTH),
  'Renovation of the kitchen and bathroom 2026',
  'Überweisungen für die Ferienwohnung',
  '日本旅行と東京での出張費用',
  'Gifts',
  'Shared with flatmates, split every month',
  'Work expenses to claim back',
  'Lisbon',
  ...Array.from({length: 16}, (_, index) => `Example tag ${index + 1}`),
].map((name, index) => ({
  id: `00000000-0000-4000-8000-0000000e0${String(index).padStart(3, '0')}`,
  name: name.slice(0, TAG_NAME_MAX_LENGTH),
  color: TAG_COLORS[index % TAG_COLORS.length],
  transactionCount: 99_999 - index,
}));

const worstBreakdown = (url: string): BankTransactionBreakdown => {
  const asked = new URL(url).searchParams;
  return {
    baseCurrency: 'EUR',
    interval: 'year',
    by: 'allCategories',
    periods: [
      {
        start: asked.get('from')!,
        end: asked.get('to')!,
        complete: false,
        total: '0.00',
        parts: ['HOUSING_AND_UTILITIES', 'GROCERIES', 'UNCATEGORIZED'].map((key, index) => ({
          key,
          label: key,
          amount: '10.00',
          count: 128_590 - index,
        })),
      },
    ],
  };
};

async function expectFits(page: Page, sheet: Locator) {
  await animationsSettled(sheet);
  expect.soft(await outside(sheet, 'a, button, p, h2, h3, li, dd, input')).toEqual([]);
  await expectNoHorizontalOverflow(page);
  if (page.viewportSize()!.width < 1000) await expectPressableAcross44px(sheet);
}

for (const {width, theme, text} of [
  {width: 1280, theme: 'light', text: '100%'},
  {width: 1000, theme: 'dark', text: '150%'},
  {width: 320, theme: 'light', text: '100%'},
  {width: 320, theme: 'dark', text: '150%'},
] as const)
  test.describe(`at ${width}px`, () => {
    test.use({hasTouch: width < 1000});

    test(`every step fits the longest names and largest counts in ${theme} at ${text} text`, async ({
      page,
      bankData,
    }) => {
      await bankData({
        accounts: [{transactions: [paid('2026-10-10', '-9.00', 'Example Bar', 'EATING_OUT')]}],
      });
      await page.setViewportSize({width, height: 720});
      await storeTheme(page, theme);
      await mockApi<TagWithCount[]>(page, `${API_URL}/tags`, WORST_TAGS);
      await mockApi<BankTransactionTotals>(page, `${API_URL}/bank-transactions/totals?**`, {
        baseCurrency: 'EUR',
        spending: '0.00',
        income: '0.00',
        net: '0.00',
        count: 149_997,
        excluded: {missingBaseAmount: 0},
      });
      await worstCaseReply(page, `${API_URL}/bank-transactions/breakdown?**`, (route) =>
        fulfillJson<BankTransactionBreakdown>(route, worstBreakdown(route.request().url())),
      );
      await page.goto('/transactions?organize=categories');
      await expectTheme(page, theme);
      await setTextSize(page, text);
      const sheet = organizeSheet(page);
      await expect(sheet.group('Other')).toHaveText([/128,588/]);
      await expectFits(page, sheet.root);

      await page.goto('/transactions?organize=tags');
      await setTextSize(page, text);
      await expect(sheet.rows).toHaveCount(WORST_TAGS.length);
      await expectFits(page, sheet.root);
      await sheet.edit(WORST_TAGS[0].name).click();
      await expect(sheet.merge).toBeVisible();
      await expectFits(page, sheet.root);
      await sheet.merge.click();
      await expect(sheet.step('Merge into')).toBeVisible();
      await expectFits(page, sheet.root);
      await sheet.root.getByRole('option').first().hover();
      await page.mouse.wheel(0, 9000);
      await expect(sheet.target('Example tag 16')).toBeInViewport({ratio: 1});
      await page.mouse.wheel(0, -9000);
      await sheet.target(WORST_TAGS[1].name).click();
      await expect(sheet.merged).toContainText('149,997 transactions');
      await expect(sheet.commit).toBeInViewport({ratio: 1});
      await expectFits(page, sheet.root);
    });
  });

const TRIP_AND_TOWN = [
  {name: 'Example trip', color: 'blue' as const},
  {name: 'Example town', color: 'teal' as const},
];
const taggedTwice = (count: number): TestBankDataRequest => ({
  accounts: [
    {
      transactions: Array.from({length: count}, (_, index) => ({
        ...paid(`2026-10-${10 + index}`, '-9.00', 'Example Bar', 'EATING_OUT'),
        tags: TRIP_AND_TOWN,
      })),
    },
  ],
});

for (const {width, text} of [
  {width: 390, text: '100%'},
  {width: 1280, text: '100%'},
  {width: 320, text: '150%'},
]) {
  test(`at ${width}px and ${text} text, a name another tag has moves nothing in Edit tag`, async ({
    page,
    bankData,
  }) => {
    await bankData(taggedTwice(1));
    await page.setViewportSize({width, height: 844});
    await setTextSize(page, text);
    await page.goto('/transactions?organize=tags');
    const sheet = organizeSheet(page);
    await sheet.edit('Example trip').click();
    await animationsSettled(sheet.root);
    const places = async () => ({
      sheet: await boxOf(sheet.root),
      name: await boxOf(sheet.name),
      commit: await boxOf(sheet.commit),
    });
    const before = await places();
    await sheet.name.fill('Example town');
    await sheet.commit.click();
    await expect(sheet.name).toHaveAccessibleDescription('You already have a tag with this name.');
    expect(layoutShifts(before, await places())).toEqual([]);
  });

  test(`at ${width}px and ${text} text, Merge tag keeps its place while the transactions with both tags are counted, can’t be, and are`, async ({
    page,
    bankData,
  }) => {
    await bankData(taggedTwice(10));
    await page.setViewportSize({width, height: 844});
    await setTextSize(page, text);
    await page.goto('/transactions?organize=tags');
    const sheet = organizeSheet(page);
    await sheet.edit('Example trip').click();
    const release = await holdRequests(page, BOTH, {then: (route) => fulfillError(route, 500)});
    const places = async () => ({
      sheet: await boxOf(sheet.root),
      result: await boxOf(sheet.root.getByText('After merging')),
      commit: await boxOf(sheet.commit),
    });
    let counting;
    try {
      await sheet.merge.click();
      await sheet.target('Example town').click();
      await expect(sheet.step('Merge tag')).toBeVisible();
      await animationsSettled(sheet.root);
      counting = await places();
      await page.clock.install();
    } finally {
      release();
    }
    await pastTheRetries(page, sheet.failure);
    expect(layoutShifts(counting, await places())).toEqual([]);
    await page.unroute(BOTH);
    await sheet.root.getByRole('button', {name: 'Try again'}).click();
    await expect(sheet.root).toContainText('10 transactions have both tags.');
    expect(layoutShifts(counting, await places())).toEqual([]);
    expect(await lineCount(sheet.merged.getByText('10 transactions', {exact: true}))).toBe(1);
  });
}

for (const width of [390, 1280])
  test(`at ${width}px, a tag form keeps its place while it saves and fails, and says why there, or once in a notice when it was closed`, async ({
    page,
    bankData,
  }) => {
    await bankData({
      accounts: [{transactions: [paid('2026-10-10', '-9.00', 'Example Bar', 'EATING_OUT')]}],
    });
    await page.setViewportSize({width, height: 844});
    await page.goto('/transactions');
    const sheet = organizeSheet(page);
    await sheet.openTags();
    await sheet.newTag.click();
    await sheet.name.fill('Example trip');
    await animationsSettled(sheet.root);
    const places = async () => ({
      sheet: await boxOf(sheet.root),
      name: await boxOf(sheet.name),
      commit: await boxOf(sheet.commit),
    });
    const before = await places();
    const said = "Couldn't create the tag. Try again.";
    const failSaving = async (meanwhile: () => Promise<void>) => {
      const release = await holdRequests(page, `${API_URL}/tags`, {
        method: 'POST',
        then: (route) => fulfillError(route, 500),
      });
      try {
        await sheet.commit.click();
        await expect(sheet.commit).toHaveAccessibleName('Creating…');
        await meanwhile();
      } finally {
        release();
      }
    };
    await failSaving(async () => expect(layoutShifts(before, await places())).toEqual([]));
    await expect(sheet.failure).toHaveText(said);
    expect(layoutShifts(before, await places())).toEqual([]);
    await expect(sheet.name).toHaveValue('Example trip');
    expect(await countAfterToasts(page, toasts(page))).toBe(0);

    await slowStepsBack(page);
    await failSaving(() => sheet.close.click());
    await expect(toasts(page)).toContainText(said);
    await expect(sheet.root).toBeHidden();
    expect(await countAfterToasts(page, toasts(page))).toBe(1);
  });

test('a tag name that turns out to be taken after its form was closed is told once in a notice', async ({
  page,
  bankData,
}) => {
  await bankData({
    accounts: [{transactions: [paid('2026-10-10', '-9.00', 'Example Bar', 'EATING_OUT')]}],
  });
  await page.goto('/transactions');
  const sheet = organizeSheet(page);
  await sheet.openTags();
  await sheet.newTag.click();
  await sheet.name.fill('Example trip');
  await errorReply(page, `${API_URL}/tags`, {method: 'POST', ...NAME_TAKEN});
  const release = await holdRequests(page, `${API_URL}/tags`, {method: 'POST'});
  await slowStepsBack(page);
  try {
    await sheet.commit.click();
    await expect.poll(() => release.held.length).toBe(1);
    await sheet.close.click();
  } finally {
    release();
  }
  await expect(toasts(page)).toContainText('You already have a tag with this name.');
  await expect(sheet.root).toBeHidden();
  expect(await countAfterToasts(page, toasts(page))).toBe(1);
});

test.describe('while a step back that Close asked for never comes', () => {
  const failOnceClosing = async (page: Page, reply: Parameters<typeof errorReply>[2]) => {
    await page.clock.install();
    await page.goto('/transactions');
    const sheet = organizeSheet(page);
    await sheet.openTags();
    await sheet.newTag.click();
    await sheet.name.fill('Example trip');
    await animationsSettled(sheet.root);
    await errorReply(page, `${API_URL}/tags`, {method: 'POST', ...reply});
    const release = await holdRequests(page, `${API_URL}/tags`, {method: 'POST'});
    await page.evaluate(() => (history.go = () => undefined));
    await pauseInstalledClock(page);
    try {
      await sheet.commit.click();
      await expect.poll(() => release.held.length).toBe(1);
      await sheet.close.click();
    } finally {
      release();
    }
    await expect
      .poll(async () => {
        await page.clock.runFor(20);
        return sheet.commit.getAttribute('aria-busy');
      })
      .toBeNull();
    return sheet;
  };

  test.beforeEach(async ({bankData}) => {
    await bankData({
      accounts: [{transactions: [paid('2026-10-10', '-9.00', 'Example Bar', 'EATING_OUT')]}],
    });
  });

  test('a failed save is told in the form after a second, without a notice', async ({page}) => {
    const sheet = await failOnceClosing(page, {status: 500});
    await expect(sheet.failure).toHaveCount(0);
    await page.clock.runFor(1_000);
    await page.clock.resume();
    await expect(sheet.failure).toHaveText("Couldn't create the tag. Try again.");
    expect(await countAfterToasts(page, toasts(page))).toBe(0);
  });

  test('a name typed after the save was refused is not marked as taken', async ({page}) => {
    const sheet = await failOnceClosing(page, NAME_TAKEN);
    await sheet.name.fill('Example journey');
    await page.clock.runFor(1_000);
    await page.clock.resume();
    await expect(sheet.name).not.toHaveAccessibleDescription(
      'You already have a tag with this name.',
    );
    expect(await countAfterToasts(page, toasts(page))).toBe(0);
  });
});
