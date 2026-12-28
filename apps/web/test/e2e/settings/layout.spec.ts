import type {Locator, Page} from '@playwright/test';
import {
  type Account,
  type AiAllowance,
  type BankImportList,
  type BankTransactionBreakdown,
  type BankTransactionBreakdownPart,
  type BankTransactionCategory,
  type BankTransactionReviewCounts,
  type BankTransactionTotals,
  type ImportReminderList,
  type ImportReminderUpdate,
  type LatestDataExportResponse,
  type NotificationSettings,
  type PendingEmailChange,
  type PersonalAccessToken,
  ReportingCurrency,
  type Session,
  TAG_COLORS,
  TAG_NAME_MAX_LENGTH,
  type TagWithCount,
  type TestBankDataRequest,
} from '@wisp/contracts';
import {mkdir} from 'node:fs/promises';
import {join} from 'node:path';

import {createAccount} from '../../data/account.data';
import {paid} from '../../data/home-bank-data.data';
import {HOME_REVIEW_COUNTS} from '../../data/home-history.data';
import {
  API_URL,
  APP_ORIGIN_HEADERS,
  expect,
  profileSettings,
  settingsDialog,
  test,
} from '../../fixtures';
import {
  fulfillJson,
  holdRequests,
  mockApi,
  mockBankConnections,
  worstCaseReply,
} from '../../utils/api-mocks';
import {IMPORTED_FILES, importSummary} from '../../utils/file-import';
import {
  animationsSettled,
  atLargeText,
  boxOf,
  expectNoHorizontalOverflow,
  expectTheme,
  storeTheme,
} from '../../utils/layout';
import {withPushKey} from '../../utils/push-device';

type Counts = Record<string, number>;

const CURRENCY: ReportingCurrency = {
  currency: 'EUR',
  confirmed: true,
  setupRequired: false,
  currencyUnavailable: false,
  suggestion: null,
  connectedCurrencies: ['EUR', 'GBP'],
  options: ['EUR', 'GBP', 'USD', 'CHF', 'JPY'],
  recalculating: false,
};

const UNCATEGORIZED = 'UNCATEGORIZED';

const DEMO_YEARS: Counts[] = [
  {GROCERIES: 96, EATING_OUT: 31, SHOPPING: 14, HOUSING_AND_UTILITIES: 24, REFUND: 2},
  {GROCERIES: 48, EATING_OUT: 17, TRANSPORTATION: 9, HOUSING_AND_UTILITIES: 12, [UNCATEGORIZED]: 3},
];

const pad = (value: number) => String(value).padStart(2, '0');
const DAY_MS = 24 * 60 * 60 * 1000;

function demoBankData(): TestBankDataRequest {
  const transactions = DEMO_YEARS.flatMap((counts, year) =>
    Object.entries(counts).flatMap(([category, count]) =>
      Array.from({length: count}, (_, index) =>
        paid(
          `${2025 + year}-${pad((index % 10) + 1)}-${pad((index % 28) + 1)}`,
          category === 'REFUND' ? '10.00' : '-10.00',
          `Example ${category.toLowerCase()}`,
          (category === UNCATEGORIZED ? 'NEEDS_REVIEW' : category) as BankTransactionCategory,
        ),
      ),
    ),
  );
  return {
    statementFiles: true,
    accounts: [
      {
        name: 'Example Card',
        importedAt: new Date(Date.now() - 3 * DAY_MS).toISOString(),
        transactionsFetchedThrough: '2026-10-31',
        transactions,
      },
    ],
  };
}

type Shown = {
  allowance: AiAllowance;
  waitingLinks: number;
  groceries: RegExp;
  uncategorized: RegExp;
  card: string;
};

const demo: Shown = {
  allowance: {left: 20_000, max: 20_000, dailyRefill: 100},
  waitingLinks: 0,
  groceries: /144$/,
  uncategorized: /^Uncategorized\s*3$/,
  card: 'Example Card',
};

const worstCase = {
  account: createAccount({
    name: 'Aleksandra Wiśniewska-Kowalczyk von Hohenberg-Ostrowska',
    email: 'bartholomew.fitzgerald@northwind-industries-holdings.example.com',
    timeZone: 'America/Argentina/Buenos_Aires',
  }),
  years: Array.from({length: 20}, (_, year): Counts => ({
    GROCERIES: 6420 + year,
    INCOME: 26,
    TRANSFER_IN: 52,
    HOUSING_AND_UTILITIES: 480,
    TAXES_AND_GOVERNMENT: 120,
    GIFTS_AND_DONATIONS: 75,
    LOANS_AND_DEBT: 60,
    CASH_WITHDRAWAL: 40,
    UNCATEGORIZED: 4999,
    ...(year === 0 ? {EDUCATION: 1} : {}),
  })),
  allowance: {left: 0, max: 1_000_000, dailyRefill: 25_000} satisfies AiAllowance,
  waiting: {waiting: 987_654, waitingUntil: '2026-12-05', waitingLast: '2027-03-14'},
  waitingLinks: 1,
  waitingEmail: {
    email: 'bartholomew.fitzgerald.the.second@northwind-industries-holdings.example.com',
    expiresAt: new Date(Date.now() + DAY_MS).toISOString(),
  },
  groceries: /128,590$/,
  uncategorized: /^Uncategorized\s*99,980$/,
  card: 'Gemeinschaftskonto Ferienwohnung Ostseeküste Kreditkartenabrechnung · EUR',
};

const LAYOUTS = [
  {width: 1440, theme: 'light'},
  {width: 1440, theme: 'dark'},
  {width: 390, theme: 'light'},
  {width: 390, theme: 'dark'},
  {width: 320, theme: 'light'},
  {width: 320, theme: 'dark'},
] as const;

async function expectSettingsFits(settings: Locator) {
  await expect
    .poll(() =>
      settings.evaluate((dialog) => {
        const right = dialog.getBoundingClientRect().right;
        return Array.from(dialog.querySelectorAll<HTMLElement>('*'))
          .filter(
            (element) =>
              !element.closest('figure') &&
              ['auto', 'scroll'].includes(getComputedStyle(element).overflowX) &&
              element.scrollWidth > element.clientWidth + 0.5,
          )
          .concat(
            Array.from(dialog.querySelectorAll<HTMLElement>('h1, h2, h3, p, button, a')).filter(
              (element) => element.getBoundingClientRect().right > right + 0.5,
            ),
          )
          .map((element) => element.textContent?.slice(0, 40));
      }),
    )
    .toEqual([]);
}

function breakdown(years: Counts[], today: string): BankTransactionBreakdown {
  const first = Number(today.slice(0, 4)) - years.length + 1;
  return {
    baseCurrency: 'EUR',
    interval: 'year',
    by: 'allCategories',
    periods: years.map((counts, index) => {
      const parts: BankTransactionBreakdownPart[] = Object.entries(counts).map(([key, count]) => ({
        key,
        label: key,
        amount: (count * 10).toFixed(2),
        count,
      }));
      return {
        start: `${first + index}-01-01`,
        end: index === years.length - 1 ? today : `${first + index}-12-31`,
        complete: index < years.length - 1,
        total: parts.reduce((sum, part) => sum + Number(part.amount), 0).toFixed(2),
        parts,
      };
    }),
  };
}

const smallTargets = (root: Locator) =>
  root.evaluate((element) =>
    Array.from(element.querySelectorAll<HTMLElement>('a, button:not([role="switch"])'))
      .filter((child) => !child.matches('p a, .hit-area'))
      .filter((child) => child.offsetParent !== null)
      .filter((child) => {
        const box = child.getBoundingClientRect();
        return box.height < 43.5 || box.width < 43.5;
      })
      .map((child) => child.getAttribute('aria-label') ?? child.textContent?.trim()),
  );

const smallTargetsOnPhone = (root: Locator, width: number) =>
  width < 768 ? smallTargets(root) : Promise.resolve([]);

async function expectPhoneSectionList(page: Page, settings: Locator, view: string, width: number) {
  if (width >= 768) return;
  await page.goto('/settings');
  const list = settings.getByRole('navigation', {name: 'Settings sections'});
  await expect(list).toBeVisible();
  await animationsSettled(settings);
  expect((await boxOf(settings)).width).toBe(width);
  await expectSettingsFits(settings);
  await capture(page, `list-${view}-${width}`);
  await expectNoHorizontalOverflow(page);
  expect.soft(await smallTargets(list)).toEqual([]);
}

async function expectDesktopColumns(settings: Locator, width: number) {
  if (width < 1000) return;
  const list = await boxOf(settings.getByRole('navigation', {name: 'Settings sections'}));
  const title = await boxOf(settings.getByRole('heading', {level: 1, name: 'Settings'}));
  const section = await boxOf(settings.getByRole('heading', {level: 2, name: 'Profile'}));
  expect(section.x).toBeGreaterThan(list.x + list.width);
  expect(section.y).toBeCloseTo(title.y, 0);
  const values = await boxOf(settings.getByRole('button', {name: /^Name /}));
  expect(values.x + values.width - section.x).toBeLessThanOrEqual(620);
}

const countFits = (list: Locator) =>
  list.getByRole('listitem').evaluateAll((rows) =>
    rows
      .map((row) => {
        const count = row.lastElementChild as HTMLElement;
        const name = row.firstElementChild as HTMLElement;
        const box = row.getBoundingClientRect();
        const countBox = count.getBoundingClientRect();
        const nameBox = name.getBoundingClientRect();
        const lineHeight = parseFloat(getComputedStyle(count).lineHeight);
        return {
          text: row.textContent,
          fits:
            countBox.height <= lineHeight + 0.5 &&
            count.scrollWidth <= count.clientWidth + 0.5 &&
            countBox.right <= box.right + 0.5 &&
            nameBox.right <= countBox.left,
        };
      })
      .filter((row) => !row.fits)
      .map((row) => row.text),
  );

async function capture(page: Page, view: string) {
  if (!process.env.SETTINGS_CAPTURE_DIR) return;
  await mkdir(process.env.SETTINGS_CAPTURE_DIR, {recursive: true});
  await page.screenshot({
    path: join(process.env.SETTINGS_CAPTURE_DIR, `${view}.png`),
    fullPage: page.viewportSize()!.width >= 768,
  });
}

async function expectSettingsScreensFit(
  page: Page,
  {
    name,
    width,
    theme,
    allowance,
    waitingLinks,
    groceries,
    uncategorized,
    card,
  }: Shown & {
    name: string;
    width: number;
    theme: 'light' | 'dark';
  },
) {
  const settings = settingsDialog(page).root;
  const profile = profileSettings(page);

  await expectPhoneSectionList(page, settings, `${name}-${theme}`, width);

  await page.goto('/settings/profile');
  await expectTheme(page, theme);
  await expect(profile.changeName).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  await animationsSettled(settings);
  await capture(page, `profile-${name}-${theme}-${width}`);
  await expectNoHorizontalOverflow(page);
  const actions = [];
  for (const action of [profile.changeName, profile.changeEmail]) {
    const button = await boxOf(action);
    actions.push({width: Math.round(button.width), right: Math.round(button.x + button.width)});
  }
  expect.soft(new Set(actions.map((action) => JSON.stringify(action))).size).toBe(1);
  await expectSettingsFits(settings);
  expect.soft(await smallTargetsOnPhone(settings, width)).toEqual([]);
  await expectDesktopColumns(settings, width);

  await atLargeText(page, async () => {
    await expectSettingsFits(settings);
    for (const {button, view, title} of [
      {button: profile.changeName, view: 'edit-name', title: 'Change name'},
      {button: profile.changeEmail, view: 'change-email', title: 'Change email'},
    ]) {
      await button.click();
      const form = page.getByRole('dialog', {name: title, exact: true});
      await expect(form).toBeVisible();
      await animationsSettled(form);
      await capture(page, `${view}-form-${name}-${theme}-${width}`);
      await expectSettingsFits(form);
      expect.soft(await smallTargetsOnPhone(form, width), title).toEqual([]);
      await settingsDialog(page).closeForm.click();
      await expect(form).toBeHidden();
    }
    for (const {view, title} of [
      {view: 'edit-time-zone', title: 'Time zone'},
      {view: 'edit-reporting-currency', title: 'Main currency'},
      {view: 'edit-month-start', title: 'Month start'},
    ]) {
      await settings.getByRole('button', {name: new RegExp(`^${title} `)}).click();
      const list = page.getByRole('dialog', {name: title});
      await expect(list).toBeVisible();
      await animationsSettled(list);
      await capture(page, `${view}-list-${name}-${theme}-${width}`);
      const box = await boxOf(list);
      expect.soft(box.x, title).toBeGreaterThanOrEqual(0);
      expect.soft(box.x + box.width, title).toBeLessThanOrEqual(width);
      expect.soft(Math.round(box.y + box.height), title).toBeLessThanOrEqual(900);
      expect.soft(await smallTargetsOnPhone(list, width), title).toEqual([]);
      await page.keyboard.press('Escape');
      await expect(list).toBeHidden();
      await expect(settings).toBeVisible();
    }
  });

  await page.goto('/settings/appearance');
  await expect(page.getByRole('radio', {name: 'System'})).toBeVisible();
  await animationsSettled(settings);
  await capture(page, `appearance-${name}-${theme}-${width}`);
  await expectNoHorizontalOverflow(page);
  await atLargeText(page, () => expectSettingsFits(settings));
  expect.soft(await smallTargetsOnPhone(settings, width)).toEqual([]);

  await page.goto('/settings/notifications');
  await expect(
    settings.getByRole('switch', {name: card.split(' · ')[0], exact: false}),
  ).toBeVisible();
  await animationsSettled(settings);
  await capture(page, `notifications-${name}-${theme}-${width}`);
  await expectNoHorizontalOverflow(page);
  await atLargeText(page, () => expectSettingsFits(settings));
  expect.soft(await smallTargetsOnPhone(settings, width)).toEqual([]);

  await page.goto('/settings/categories');
  const list = page.getByRole('region', {name: 'Transactions per category'});
  await expect(list.getByRole('listitem').first()).toBeVisible();
  await expect(list.locator('[aria-busy]')).toHaveCount(0);
  await capture(page, `categories-${name}-${theme}-${width}`);
  await expectNoHorizontalOverflow(page);
  expect.soft(await countFits(list)).toEqual([]);
  const allowanceSwitch = settings.getByRole('switch', {name: /Categorize with AI/});
  await expect(allowanceSwitch).toHaveAccessibleDescription(
    `${allowance.left.toLocaleString('en-US')} of ${allowance.max.toLocaleString('en-US')} transactions left. It refills by ${allowance.dailyRefill.toLocaleString('en-US')} a day.`,
  );
  await expect(settings.getByRole('link', {name: / waiting$/})).toHaveCount(waitingLinks);
  expect.soft(await smallTargetsOnPhone(settings, width)).toEqual([]);
  await expect(list.getByRole('listitem').filter({hasText: 'Groceries'})).toHaveText(groceries);
  await expect(list.getByRole('listitem').last()).toHaveText(uncategorized);
}

for (const {width, theme} of LAYOUTS) {
  test(`Settings fits demo data at ${width}px in ${theme}`, async ({page, bankData}) => {
    test.setTimeout(30_000);
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.setViewportSize({width, height: 900});
    await storeTheme(page, theme);
    const {
      bankAccounts: [card],
    } = await bankData(demoBankData());
    const reminder = await page.request.put(`${API_URL}/import-reminders/${card.id}`, {
      data: {day: 28} satisfies ImportReminderUpdate,
      headers: APP_ORIGIN_HEADERS,
    });
    expect(reminder.status()).toBe(200);
    await withPushKey(page);
    await expectSettingsScreensFit(page, {...demo, name: 'demo', width, theme});
    expect(errors).toEqual([]);
  });
}

test.describe('against worst-case replies', () => {
  test.use({storageState: {cookies: [], origins: []}});

  for (const {width, theme} of LAYOUTS) {
    test(`Settings fits worst-case data at ${width}px in ${theme}`, async ({page}) => {
      test.setTimeout(30_000);
      const errors: string[] = [];
      page.on('pageerror', (error) => errors.push(error.message));
      await page.setViewportSize({width, height: 900});
      await storeTheme(page, theme);
      await mockApi<Account>(page, '**/accounts/me', worstCase.account);
      await mockApi<PendingEmailChange>(page, '**/auth/change-email', {
        pending: worstCase.waitingEmail,
      });
      await mockApi<Session[]>(page, '**/auth/sessions', []);
      await mockApi<AiAllowance>(page, '**/accounts/me/ai-allowance', worstCase.allowance);
      await mockApi<ReportingCurrency>(page, '**/reporting-currency', CURRENCY);
      await mockApi<NotificationSettings>(page, `${API_URL}/notifications`, {
        publicKey: 'BExamplePublicKey',
        preferences: {bankConnections: true},
      });
      await mockBankConnections(page, [
        {
          ...IMPORTED_FILES,
          bankAccounts: [{...IMPORTED_FILES.bankAccounts[0], name: worstCase.card}],
        },
      ]);
      await mockApi<BankImportList>(page, `${API_URL}/bank-imports`, {imports: [], mapper: false});
      await mockApi<ImportReminderList>(page, `${API_URL}/import-reminders`, {
        reminders: [
          {
            bankAccountId: IMPORTED_FILES.bankAccounts[0].id,
            lastImportedAt: '2026-11-01T12:00:00.000Z',
            outOfDate: false,
            day: 28,
            paused: false,
            nextEmailDate: '2026-11-28',
          },
        ],
      });
      await mockApi<BankTransactionReviewCounts>(page, '**/bank-transactions/review-counts', {
        ...HOME_REVIEW_COUNTS,
        ...worstCase.waiting,
      });
      await worstCaseReply(page, '**/bank-transactions/breakdown?**', (route) => {
        const today = new URL(route.request().url()).searchParams.get('to')!;
        return fulfillJson<BankTransactionBreakdown>(route, breakdown(worstCase.years, today));
      });
      await expectSettingsScreensFit(page, {...worstCase, name: 'worst-case', width, theme});
      expect(errors).toEqual([]);
    });
  }

  const worstSessions: Session[] = [
    {
      id: 'current-session',
      name: 'Samsung Internet on a Samsung Galaxy Tab S9 Ultra',
      ip: '2001:db8:1234:5678:9abc:def0:1234:5678',
      location: 'Sankt Gallenkirch, Vorarlberg, Republik Österreich',
      isCurrent: true,
    },
    {
      id: 'other-session',
      name: 'Firefox on Linux',
      ip: '2001:0db8:85a3:0000:0000:8a2e:0370:7334',
      location: 'Llanfairpwllgwyngyllgogerychwyrndrobwllllantysiliogogogoch, Wales',
      isCurrent: false,
    },
  ].map((session) => ({
    ...session,
    deviceType: 'tablet' as const,
    browserType: 'Samsung Internet',
    createdAt: '2026-01-01T00:00:00.000Z',
    lastSeenAt: '2026-01-01T00:00:00.000Z',
  }));

  for (const {width, theme} of [
    {width: 1440, theme: 'light'},
    {width: 1440, theme: 'dark'},
    {width: 390, theme: 'light'},
    {width: 320, theme: 'light'},
    {width: 320, theme: 'dark'},
  ] as const) {
    test(`Security, its password form and a device's confirmation fit long devices at ${width}px in ${theme} at 150% text`, async ({
      page,
    }) => {
      await page.setViewportSize({width, height: 900});
      await storeTheme(page, theme);
      await mockApi<Account>(page, '**/accounts/me', {
        ...worstCase.account,
        twoFactorEnabled: true,
      });
      await mockApi<Session[]>(page, '**/auth/sessions', worstSessions);
      const settings = settingsDialog(page).root;
      await page.goto('/settings/security');
      await expectTheme(page, theme);
      const devices = settings.getByRole('region', {name: 'Logged-in devices'});
      await expect(devices.getByRole('listitem')).toHaveCount(2);
      await page.evaluate(() => document.fonts.ready);

      await atLargeText(page, async () => {
        await animationsSettled(settings);
        await capture(page, `security-${theme}-${width}`);
        await expectSettingsFits(settings);
        await expectNoHorizontalOverflow(page);
        expect.soft(await overflowing(devices, 'li > span, li > span > span')).toEqual([]);
        expect.soft(await smallTargetsOnPhone(devices, width)).toEqual([]);
        expect
          .soft(await smallTargetsOnPhone(settings.locator('[data-setting=password]'), width))
          .toEqual([]);

        await settings.getByRole('button', {name: /^Password/}).click();
        const form = page.getByRole('dialog', {name: 'Change password', exact: true});
        await expect(form).toBeVisible();
        await animationsSettled(form);
        await capture(page, `password-form-${theme}-${width}`);
        await expectSettingsFits(form);
        expect.soft(await smallTargetsOnPhone(form, width)).toEqual([]);
        await form.getByRole('button', {name: 'Cancel', exact: true}).click();
        await expect(form).toBeHidden();

        await devices.getByRole('button', {name: `Log out ${worstSessions[1].name}`}).click();
        const over = page.getByRole('alertdialog', {name: /^Log out /});
        await expect(over).toContainText(worstSessions[1].ip);
        await animationsSettled(over);
        await capture(page, `device-confirmation-${theme}-${width}`);
        const box = await boxOf(over);
        expect(box.x).toBeGreaterThanOrEqual(0);
        expect(box.x + box.width).toBeLessThanOrEqual(width);
        expect(box.y + box.height).toBeLessThanOrEqual(900);
        expect.soft(await overflowing(over, 'h2, dd, button')).toEqual([]);
        await over.getByRole('button', {name: 'Cancel', exact: true}).click();
        await expect(over).toBeHidden();

        await settings.getByRole('button', {name: 'Show steps', exact: true}).click();
        await expect(settings.getByRole('figure', {name: 'Server URL'})).toBeVisible();
        await capture(page, `connect-steps-${theme}-${width}`);
        await expectSettingsFits(settings);
        expect.soft(await smallTargetsOnPhone(settings, width)).toEqual([]);
      });
    });
  }

  const worstTags: TagWithCount[] = [
    'W'.repeat(TAG_NAME_MAX_LENGTH),
    'Renovation of the kitchen and bathroom 2026',
    'Überweisungen für die Ferienwohnung',
    '日本旅行と東京での出張費用',
    'Gifts',
    'Shared with flatmates, split every month',
    'Work expenses to claim back',
    'Lisbon',
  ].map((name, index) => ({
    id: `00000000-0000-4000-8000-00000000e0${index}0`,
    name: name.slice(0, TAG_NAME_MAX_LENGTH),
    color: TAG_COLORS[index],
    transactionCount: 99_999 - index,
  }));

  const shortOnNarrow = (boxes: {height: number}[], width: number) =>
    width < 640 ? boxes.map((box) => box.height).filter((height) => height < 44) : [];

  const overflowing = (root: Locator, selector: string) =>
    root.evaluate((element, selector) => {
      const right = element.getBoundingClientRect().right;
      return Array.from(element.querySelectorAll<HTMLElement>(selector))
        .filter(
          (child) =>
            child.scrollWidth > child.clientWidth + 0.5 ||
            child.getBoundingClientRect().right > right + 0.5,
        )
        .map((child) => child.textContent);
    }, selector);

  for (const {width, theme, text} of [
    {width: 1440, theme: 'light', text: 100},
    {width: 1440, theme: 'dark', text: 150},
    {width: 320, theme: 'light', text: 100},
    {width: 320, theme: 'dark', text: 100},
    {width: 320, theme: 'light', text: 150},
  ] as const) {
    test(`Edit tag and its merge steps fit worst-case tags at ${width}px in ${theme} at ${text}% text`, async ({
      page,
    }) => {
      await page.setViewportSize({width, height: 800});
      await storeTheme(page, theme);
      await mockApi<Account>(page, '**/accounts/me', worstCase.account);
      await mockApi<TagWithCount[]>(page, `${API_URL}/tags`, worstTags);
      await mockApi<BankTransactionTotals>(page, `${API_URL}/bank-transactions/totals?**`, {
        baseCurrency: 'EUR',
        spending: '0.00',
        income: '0.00',
        net: '0.00',
        count: 150_000,
        excluded: {missingBaseAmount: 0},
      });
      await page.goto('/settings/tags');
      await expectTheme(page, theme);
      await page.addStyleTag({content: `html { font-size: ${text}%; }`});
      const [longest, kept] = worstTags;
      const settings = settingsDialog(page).root;
      const tags = settings.getByRole('region', {name: 'Your tags'});
      await expect(tags.getByRole('listitem')).toHaveCount(worstTags.length);
      await animationsSettled(settings);
      await page.evaluate(() => document.fonts.ready);
      await capture(page, `tags-${theme}-${width}-${text}`);
      await expectSettingsFits(settings);
      expect.soft(await smallTargetsOnPhone(settings, width)).toEqual([]);

      await settings.getByRole('button', {name: new RegExp(`^${longest.name} `)}).click();
      const dialog = page.getByRole('dialog', {name: 'Edit tag', exact: true});
      await expect(dialog).toBeVisible();
      await animationsSettled(dialog);

      const colours = dialog.getByRole('radio');
      await expect(colours).toHaveCount(TAG_COLORS.length);
      const boxes = await Promise.all((await colours.all()).map(boxOf));
      expect(new Set(boxes.map((box) => Math.round(box.y))).size).toBe(1);
      expect.soft(shortOnNarrow(boxes, width)).toEqual([]);
      expect.soft(await overflowing(dialog, '[role="radiogroup"], form > *')).toEqual([]);
      await expectSettingsFits(dialog);
      await expectNoHorizontalOverflow(page);
      await capture(page, `tag-edit-${theme}-${width}-${text}`);

      await dialog.getByRole('button', {name: 'Merge into another tag'}).click();
      const merge = page.getByRole('dialog', {name: 'Merge tag', exact: true});
      await merge.getByRole('button', {name: /^Merge into /}).click();
      const picker = page.getByRole('dialog', {name: 'Merge into'});
      const keptOption = picker.getByRole('option', {name: kept.name, exact: true});
      await expect(keptOption).toBeVisible();
      await animationsSettled(picker);
      expect.soft(await overflowing(picker, '[role="option"] > *')).toEqual([]);
      await expectSettingsFits(picker);
      await expectNoHorizontalOverflow(page);
      await capture(page, `tag-merge-${theme}-${width}-${text}`);

      await keptOption.click();
      await expect(picker).toBeHidden();
      await expect(merge.getByText(/150,000 transactions/)).toBeVisible();
      const confirm = merge.getByRole('button', {name: 'Merge tag', exact: true});
      await expect(confirm).toBeEnabled();
      expect.soft(await overflowing(merge, 'button, dl > div')).toEqual([]);
      await expectSettingsFits(merge);
      await expectNoHorizontalOverflow(page);
      await capture(page, `tag-merge-confirm-${theme}-${width}-${text}`);
      expect.soft(await smallTargetsOnPhone(merge, width)).toEqual([]);
    });
  }

  const worstAccountName = worstCase.card.split(' · ')[0];
  const worstImports = Array.from({length: 7}, (_, index) =>
    importSummary({
      id: `00000000-0000-4000-8000-00000000070${index}`,
      filesCount: 12,
      rowsAdded: 98_765,
      rowsDoubtful: index === 0 ? 4_321 : 0,
      createdAt: `2026-11-0${index + 1}T08:00:00.000Z`,
      accounts: [
        {...importSummary().accounts[0], name: worstAccountName},
        {
          ...importSummary().accounts[0],
          id: '00000000-0000-4000-8000-0000000007ff',
          name: 'Lisbon',
        },
      ],
    }),
  );
  const worstToken: PersonalAccessToken = {
    id: '00000000-0000-4000-8000-000000000702',
    name: 'W'.repeat(100),
    prefix: 'wisp_pat_example',
    scopes: ['read'],
    createdAt: '2026-01-02T12:00:00.000Z',
    lastUsedAt: '2026-01-03T12:30:00.000Z',
    expiresAt: '2027-01-02T12:00:00.000Z',
  };

  for (const {width, theme} of [
    {width: 1440, theme: 'light'},
    {width: 1440, theme: 'dark'},
    {width: 390, theme: 'light'},
    {width: 320, theme: 'light'},
    {width: 320, theme: 'dark'},
  ] as const) {
    test(`Your data and Integrations, the new token form and a token's confirmation fit long names at ${width}px in ${theme} at 150% text`, async ({
      page,
    }) => {
      await page.setViewportSize({width, height: 900});
      await storeTheme(page, theme);
      await mockApi<Account>(page, '**/accounts/me', worstCase.account);
      await mockBankConnections(page, [IMPORTED_FILES]);
      await mockApi<BankImportList>(page, `${API_URL}/bank-imports`, {
        imports: worstImports,
        mapper: false,
      });
      await mockApi<LatestDataExportResponse>(page, `${API_URL}/data-exports/latest`, {
        export: {
          id: '00000000-0000-4000-8000-000000000703',
          status: 'ready',
          createdAt: '2026-11-30T08:00:00.000Z',
          expiresAt: '2026-12-01T08:00:00.000Z',
        },
      });
      await mockApi<PersonalAccessToken[]>(page, `${API_URL}/personal-access-tokens`, [worstToken]);
      const settings = settingsDialog(page).root;

      await page.goto('/settings/data');
      await expectTheme(page, theme);
      await expect(settings.getByRole('button', {name: /98,765/})).toHaveCount(7);
      await expect(settingsDialog(page).exportState).toHaveText('Your file is ready');
      await page.evaluate(() => document.fonts.ready);
      await atLargeText(page, async () => {
        await animationsSettled(settings);
        await capture(page, `data-${theme}-${width}`);
        await expectSettingsFits(settings);
        await expectNoHorizontalOverflow(page);
        expect.soft(await smallTargetsOnPhone(settings, width)).toEqual([]);
      });

      await page.goto('/settings/integrations');
      const tokens = settings.getByRole('region', {name: 'Access tokens'});
      await expect(tokens.getByRole('listitem')).toHaveCount(1);
      await atLargeText(page, async () => {
        await animationsSettled(settings);
        await capture(page, `integrations-${theme}-${width}`);
        await expectSettingsFits(settings);
        expect.soft(await smallTargetsOnPhone(settings, width)).toEqual([]);

        await tokens.getByRole('button', {name: 'New token'}).click();
        const form = page.getByRole('dialog', {name: 'New access token', exact: true});
        await expect(form).toBeVisible();
        await animationsSettled(form);
        await capture(page, `new-token-form-${theme}-${width}`);
        await expectSettingsFits(form);
        expect.soft(await smallTargetsOnPhone(form, width)).toEqual([]);
        await form.getByRole('button', {name: 'Cancel', exact: true}).click();
        await expect(form).toBeHidden();

        await tokens.getByRole('button', {name: `Revoke ${worstToken.name}`}).click();
        const over = page.getByRole('alertdialog', {name: /^Revoke .*\?$/});
        await expect(over).toContainText(worstToken.prefix);
        await animationsSettled(over);
        await capture(page, `token-confirmation-${theme}-${width}`);
        const box = await boxOf(over);
        expect(box.x).toBeGreaterThanOrEqual(0);
        expect(box.x + box.width).toBeLessThanOrEqual(width);
        expect(box.y + box.height).toBeLessThanOrEqual(900);
        expect.soft(await overflowing(over, 'h2, dd, button')).toEqual([]);
        await over.getByRole('button', {name: 'Cancel', exact: true}).click();
        await expect(over).toBeHidden();
      });
    });
  }

  test('a ready export keeps its line height while Download is pending on a phone', async ({
    page,
  }) => {
    await page.setViewportSize({width: 390, height: 900});
    await mockApi<Account>(page, '**/accounts/me', worstCase.account);
    await mockApi<LatestDataExportResponse>(page, `${API_URL}/data-exports/latest`, {
      export: {
        id: '00000000-0000-4000-8000-000000000703',
        status: 'ready',
        createdAt: '2026-11-30T08:00:00.000Z',
        expiresAt: '2026-12-01T08:00:00.000Z',
      },
    });
    const release = await holdRequests(page, '**/data-exports/*/file', {
      then: (route) => route.fulfill({status: 500}),
    });
    const settings = settingsDialog(page).root;
    await page.goto('/settings/data');
    const line = settingsDialog(page).exportWords(/^Available until/);
    await expect(line).toBeVisible();
    const before = (await boxOf(line)).height;
    await settings.getByRole('button', {name: 'Download', exact: true}).click();
    try {
      await expect(settings.getByRole('button', {name: 'Downloading…'})).toBeVisible();
      expect((await boxOf(line)).height).toBe(before);
    } finally {
      release();
    }
    await expect(settings.getByRole('button', {name: 'Download', exact: true})).toBeVisible();
  });
});
