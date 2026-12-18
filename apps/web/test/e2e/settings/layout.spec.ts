import type {Locator, Page} from '@playwright/test';
import {
  type AiAllowance,
  type BankTransactionBreakdown,
  type BankTransactionBreakdownPart,
  type BankTransactionTotals,
  type ImportReminderList,
  type NotificationSettings,
  type ReportingCurrency,
  TAG_COLORS,
  TAG_NAME_MAX_LENGTH,
  type TagWithCount,
} from '@wisp/contracts';
import {mkdir} from 'node:fs/promises';
import {join} from 'node:path';

import {createAccount} from '../../data/account.data';
import {HOME_REVIEW_COUNTS} from '../../data/home-history.data';
import {API_URL, expect, test} from '../../fixtures';
import {fulfillJson, mockBankConnections, mockJson} from '../../utils/api-mocks';
import {IMPORTED_FILES, importSummary} from '../../utils/file-import';
import {
  animationsSettled,
  atLargeText,
  boxOf,
  expectNoHorizontalOverflow,
  expectTheme,
  storeTheme,
} from '../../utils/layout';
import {overSettings, settingsDialog} from '../../utils/settings';

test.use({storageState: {cookies: [], origins: []}});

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

const data = {
  demo: {
    account: createAccount({name: 'Alex Example', email: 'alex@example.com'}),
    years: [
      {GROCERIES: 96, EATING_OUT: 31, SHOPPING: 14, HOUSING_AND_UTILITIES: 24, REFUND: 2},
      {GROCERIES: 48, EATING_OUT: 17, TRANSPORTATION: 9, HOUSING_AND_UTILITIES: 12},
    ] as Counts[],
    allowance: {left: 18_640, max: 20_000, dailyRefill: 100} satisfies AiAllowance,
    waiting: 0,
    card: 'Example Card · EUR',
  },
  'worst-case': {
    account: createAccount({
      name: 'Aleksandra Wiśniewska-Kowalczyk von Hohenberg-Ostrowska',
      email: 'bartholomew.fitzgerald@northwind-industries-holdings.example.com',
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
    // The allowance config has no upper bound, so a seven-digit maximum is possible.
    allowance: {left: 0, max: 1_000_000, dailyRefill: 25_000} satisfies AiAllowance,
    waiting: 987_654,
    card: 'Gemeinschaftskonto Ferienwohnung Ostseeküste Kreditkartenabrechnung · EUR',
  },
};

/** Nothing in Settings, or in a list opened over it, is wider than its box or scrolls sideways inside it. */
async function expectSettingsFits(settings: Locator) {
  await expect
    .poll(() =>
      settings.evaluate((dialog) => {
        const right = dialog.getBoundingClientRect().right;
        return Array.from(dialog.querySelectorAll<HTMLElement>('*'))
          .filter(
            (element) =>
              // A code block scrolls its code sideways by design.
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

// A switch's target is its whole row (`SwitchRow`), which flips it from anywhere. A link inside a sentence is
// exempt from target sizes (WCAG 2.5.8, inline).
const smallTargets = (root: Locator) =>
  root.evaluate((element) =>
    Array.from(element.querySelectorAll<HTMLElement>('a, button:not([role="switch"])'))
      .filter((child) => !child.matches('p a'))
      .filter((child) => child.offsetParent !== null)
      .filter((child) => {
        const box = child.getBoundingClientRect();
        return box.height < 43.5 || box.width < 43.5;
      })
      .map((child) => child.getAttribute('aria-label') ?? child.textContent?.trim()),
  );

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
    // A full-page capture would paint the phone tab bar mid-page.
    fullPage: page.viewportSize()!.width >= 768,
  });
}

for (const [name, {account, years, allowance, waiting, card}] of Object.entries(data)) {
  for (const {width, theme} of [
    {width: 1440, theme: 'light'},
    {width: 1440, theme: 'dark'},
    {width: 390, theme: 'light'},
    {width: 390, theme: 'dark'},
    {width: 320, theme: 'light'},
    {width: 320, theme: 'dark'},
  ] as const) {
    test(`Settings fits ${name} data at ${width}px in ${theme}`, async ({page}) => {
      // Four sections and four forms, each at two text sizes.
      test.setTimeout(30_000);
      const errors: string[] = [];
      page.on('pageerror', (error) => errors.push(error.message));
      await page.setViewportSize({width, height: 900});
      await storeTheme(page, theme);
      await mockJson(page, '**/accounts/me', account);
      await mockJson(page, '**/auth/sessions', []);
      await mockJson(page, '**/accounts/me/ai-allowance', allowance);
      await mockJson(page, '**/reporting-currency', CURRENCY);
      await mockJson(page, `${API_URL}/notifications`, {
        publicKey: 'BExamplePublicKey',
        preferences: {bankConnections: true},
      } satisfies NotificationSettings);
      await mockBankConnections(page, [
        {...IMPORTED_FILES, bankAccounts: [{...IMPORTED_FILES.bankAccounts[0], name: card}]},
      ]);
      await mockJson(page, `${API_URL}/bank-imports`, {imports: [], mapper: false});
      await mockJson(page, `${API_URL}/import-reminders`, {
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
      } satisfies ImportReminderList);
      await mockJson(page, '**/bank-transactions/review-counts', {
        ...HOME_REVIEW_COUNTS,
        waiting,
        waitingUntil: waiting ? '2026-12-05' : null,
        waitingLast: waiting ? '2027-03-14' : null,
      });
      await page.route('**/bank-transactions/breakdown?**', (route) => {
        const today = new URL(route.request().url()).searchParams.get('to')!;
        return fulfillJson(route, breakdown(years, today));
      });
      const phone = width < 768;
      const settings = settingsDialog(page);

      if (phone) {
        await page.goto('/settings');
        const list = settings.getByRole('navigation', {name: 'Settings sections'});
        await expect(list).toBeVisible();
        await animationsSettled(settings);
        // Full screen on phones.
        expect(await boxOf(settings)).toEqual({x: 0, y: 0, width, height: 900});
        await expectSettingsFits(settings);
        await capture(page, `list-${name}-${theme}-${width}`);
        await expectNoHorizontalOverflow(page);
        expect.soft(await smallTargets(list)).toEqual([]);
      }

      await page.goto('/settings/profile');
      await expectTheme(page, theme);
      await expect(page.getByTestId('edit-name-button')).toBeVisible();
      await page.evaluate(() => document.fonts.ready);
      await animationsSettled(settings);
      await capture(page, `profile-${name}-${theme}-${width}`);
      await expectNoHorizontalOverflow(page);
      const actions = [];
      for (const id of ['edit-name-button', 'change-email-button']) {
        const button = await boxOf(page.getByTestId(id));
        actions.push({width: Math.round(button.width), right: Math.round(button.x + button.width)});
      }
      expect.soft(new Set(actions.map((action) => JSON.stringify(action))).size).toBe(1);
      await expectSettingsFits(settings);
      if (phone) expect.soft(await smallTargets(settings)).toEqual([]);
      else {
        await animationsSettled(settings);
        const dialog = await boxOf(settings);
        expect(dialog.width).toBeLessThanOrEqual(896);
        expect(dialog.height).toBeLessThanOrEqual(704);
        const nav = await boxOf(settings.getByRole('navigation', {name: 'Settings sections'}));
        const title = await boxOf(settings.getByRole('heading', {level: 2, name: 'Profile'}));
        expect(Math.round(nav.x + nav.width - dialog.x)).toBeLessThanOrEqual(208);
        expect(title.x).toBeGreaterThan(nav.x + nav.width);
      }

      // Each Profile form fits inside Settings too, at 150% text.
      await atLargeText(page, async () => {
        await expectSettingsFits(settings);
        for (const {button, title} of [
          {button: 'edit-name-button', title: 'Change name'},
          {button: 'change-email-button', title: 'Change email'},
        ]) {
          await page.getByTestId(button).click();
          const form = settings.getByRole('region', {name: title});
          await expect(form).toBeVisible();
          await capture(page, `${button}-form-${name}-${theme}-${width}`);
          await expectSettingsFits(settings);
          if (phone) expect.soft(await smallTargets(form), title).toEqual([]);
          await settings.getByRole('button', {name: 'Back to Profile'}).click();
          await expect(form).toBeHidden();
        }
        // Time zone and Main currency are picked from a list over Settings: a dropdown, a sheet on phones.
        for (const {button, title} of [
          {button: 'edit-time-zone-button', title: 'Time zone'},
          {button: 'edit-reporting-currency-button', title: 'Main currency'},
        ]) {
          await page.getByTestId(button).click();
          const list = page.getByRole('dialog', {name: title});
          await expect(list).toBeVisible();
          await animationsSettled(list);
          await capture(page, `${button}-list-${name}-${theme}-${width}`);
          const box = await boxOf(list);
          expect.soft(box.x, title).toBeGreaterThanOrEqual(0);
          expect.soft(box.x + box.width, title).toBeLessThanOrEqual(width);
          expect.soft(box.y + box.height, title).toBeLessThanOrEqual(900);
          if (phone) expect.soft(await smallTargets(list), title).toEqual([]);
          await page.keyboard.press('Escape');
          await expect(list).toBeHidden();
          await expect(settings).toBeVisible();
        }
      });

      await page.goto('/settings/appearance');
      await expect(page.getByRole('radio', {name: 'Brand colours'})).toBeVisible();
      await animationsSettled(settings);
      await capture(page, `appearance-${name}-${theme}-${width}`);
      await expectNoHorizontalOverflow(page);
      await atLargeText(page, () => expectSettingsFits(settings));
      if (phone) expect.soft(await smallTargets(settings)).toEqual([]);

      await page.goto('/settings/notifications');
      await expect(page.getByTestId('import-reminder-row')).toBeVisible();
      await animationsSettled(settings);
      await capture(page, `notifications-${name}-${theme}-${width}`);
      await expectNoHorizontalOverflow(page);
      await atLargeText(page, () => expectSettingsFits(settings));
      if (phone) expect.soft(await smallTargets(settings)).toEqual([]);

      await page.goto('/settings/categories');
      const list = page.getByRole('region', {name: 'Transactions per category'});
      await expect(list.getByRole('listitem').first()).toBeVisible();
      await expect(list.locator('[aria-busy]')).toHaveCount(0);
      await capture(page, `categories-${name}-${theme}-${width}`);
      await expectNoHorizontalOverflow(page);
      expect.soft(await countFits(list)).toEqual([]);
      const allowanceRow = page.getByTestId('ai-categorization-row');
      await expect(allowanceRow).toContainText(
        `${allowance.left.toLocaleString('en-US')} of ${allowance.max.toLocaleString('en-US')} transactions left. It refills by ${allowance.dailyRefill.toLocaleString('en-US')} a day.`,
      );
      await expect(allowanceRow.getByRole('link')).toHaveCount(waiting ? 1 : 0);
      if (phone) expect.soft(await smallTargets(allowanceRow)).toEqual([]);
      if (name === 'worst-case') {
        await expect(list.getByRole('listitem').filter({hasText: 'Groceries'})).toHaveText(
          /128,590$/,
        );
        await expect(list.getByRole('listitem').last()).toHaveText(/^Uncategorized\s*99,980$/);
      }
      expect(errors).toEqual([]);
    });
  }
}

/** Logged-in devices with long names, IPv6 addresses and places, this device first. */
const worstSessions = [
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
  deviceType: 'tablet',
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
    await mockJson(page, '**/accounts/me', {...data['worst-case'].account, twoFactorEnabled: true});
    await mockJson(page, '**/auth/sessions', worstSessions);
    const phone = width < 768;
    const settings = settingsDialog(page);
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
      if (phone) {
        expect.soft(await smallTargets(devices)).toEqual([]);
        expect.soft(await smallTargets(page.locator('#setting-password'))).toEqual([]);
      }

      await page.getByTestId('change-password-button').click();
      const form = settings.getByRole('region', {name: 'Change password'});
      await expect(form).toBeVisible();
      await capture(page, `password-form-${theme}-${width}`);
      await expectSettingsFits(settings);
      if (phone) expect.soft(await smallTargets(form)).toEqual([]);
      await form.getByRole('button', {name: 'Cancel', exact: true}).click();
      await expect(form).toBeHidden();

      await devices.getByRole('button', {name: `Log out ${worstSessions[1].name}`}).click();
      const over = overSettings(page);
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
    });
  });
}

/** One tag per colour with long, unbreakable and non-Latin names and five-digit counts. */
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

/** Names of the elements in `root` wider than their box or past its right edge. */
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
    await mockJson(page, '**/accounts/me', data['worst-case'].account);
    await mockJson(page, `${API_URL}/tags`, worstTags);
    await mockJson(page, `${API_URL}/bank-transactions/totals?**`, {
      baseCurrency: 'EUR',
      spending: '0.00',
      income: '0.00',
      net: '0.00',
      count: 150_000,
      excluded: {missingBaseAmount: 0},
    } satisfies BankTransactionTotals);
    await page.goto('/settings/tags');
    await expectTheme(page, theme);
    if (text !== 100) await page.addStyleTag({content: `html { font-size: ${text}%; }`});
    const [longest, kept] = worstTags;
    const settings = settingsDialog(page);
    const tags = settings.getByRole('region', {name: 'Your tags'});
    await expect(tags.getByRole('listitem')).toHaveCount(worstTags.length);
    await animationsSettled(settings);
    await page.evaluate(() => document.fonts.ready);
    await capture(page, `tags-${theme}-${width}-${text}`);
    await expectSettingsFits(settings);
    if (width < 768) expect.soft(await smallTargets(settings)).toEqual([]);

    await settings.getByRole('button', {name: new RegExp(`^${longest.name} `)}).click();
    const dialog = settings.getByRole('region', {name: 'Edit tag'});
    await expect(dialog).toBeVisible();

    const colours = dialog.getByRole('radio');
    await expect(colours).toHaveCount(TAG_COLORS.length);
    const boxes = await Promise.all((await colours.all()).map(boxOf));
    expect(new Set(boxes.map((box) => Math.round(box.y))).size).toBe(1);
    if (width < 640) for (const box of boxes) expect.soft(box.height).toBeGreaterThanOrEqual(44);
    expect.soft(await overflowing(dialog, '[role="radiogroup"], form > *')).toEqual([]);
    await expectSettingsFits(settings);
    await expectNoHorizontalOverflow(page);
    await capture(page, `tag-edit-${theme}-${width}-${text}`);

    await dialog.getByRole('button', {name: 'Merge into another tag'}).click();
    const merge = settings.getByRole('region', {name: 'Merge tag'});
    await merge.getByRole('combobox', {name: 'Merge into'}).click();
    const picker = page.getByRole('dialog', {name: 'Merge into'});
    const keptOption = picker.getByRole('option', {name: kept.name, exact: true});
    await expect(keptOption).toBeVisible();
    await animationsSettled(picker);
    expect.soft(await overflowing(picker, '[role="option"]')).toEqual([]);
    await expectSettingsFits(picker);
    await expectNoHorizontalOverflow(page);
    await capture(page, `tag-merge-${theme}-${width}-${text}`);

    await keptOption.click();
    await expect(picker).toBeHidden();
    await expect(merge.getByTestId('merge-result')).toContainText('150,000 transactions');
    const confirm = merge.getByRole('button', {name: 'Merge tag', exact: true});
    await expect(confirm).toBeEnabled();
    expect.soft(await overflowing(merge, 'button, dl > div')).toEqual([]);
    await expectSettingsFits(settings);
    await expectNoHorizontalOverflow(page);
    await capture(page, `tag-merge-confirm-${theme}-${width}-${text}`);
    if (width < 768) expect.soft(await smallTargets(merge)).toEqual([]);
  });
}

const worstAccountName = data['worst-case'].card.split(' · ')[0];
/** Imports into long-named accounts, the newest still holding rows to look at. */
const worstImports = Array.from({length: 7}, (_, index) =>
  importSummary({
    id: `00000000-0000-4000-8000-00000000070${index}`,
    filesCount: 12,
    rowsAdded: 98_765,
    rowsDoubtful: index === 0 ? 4_321 : 0,
    createdAt: `2026-11-0${index + 1}T08:00:00.000Z`,
    accounts: [
      {...importSummary().accounts[0], name: worstAccountName},
      {...importSummary().accounts[0], id: '00000000-0000-4000-8000-0000000007ff', name: 'Lisbon'},
    ],
  }),
);
const worstToken = {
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
    await mockJson(page, '**/accounts/me', data['worst-case'].account);
    await mockBankConnections(page, [IMPORTED_FILES]);
    await mockJson(page, `${API_URL}/bank-imports`, {imports: worstImports, mapper: false});
    await mockJson(page, `${API_URL}/data-exports/latest`, {
      export: {
        id: '00000000-0000-4000-8000-000000000703',
        status: 'ready',
        createdAt: '2026-11-30T08:00:00.000Z',
        expiresAt: '2026-12-01T08:00:00.000Z',
      },
    });
    await mockJson(page, `${API_URL}/personal-access-tokens`, [worstToken]);
    const phone = width < 768;
    const settings = settingsDialog(page);

    await page.goto('/settings/data');
    await expectTheme(page, theme);
    await expect(settings.getByTestId('bank-import-row')).toHaveCount(7);
    await expect(settings.getByText('Your file is ready')).toBeVisible();
    await page.evaluate(() => document.fonts.ready);
    if (width === 390) {
      // "Downloading…" is wider than "Download", and the line beside it stays one line tall.
      let release!: () => void;
      const held = new Promise<void>((resolve) => (release = resolve));
      await page.route('**/data-exports/*/file', async (route) => {
        await held;
        await route.fulfill({status: 500});
      });
      const line = settings.getByText(/^Available until/);
      const before = (await boxOf(line)).height;
      await settings.getByRole('button', {name: 'Download', exact: true}).click();
      try {
        await expect(settings.getByRole('button', {name: 'Downloading…'})).toBeVisible();
        expect((await boxOf(line)).height).toBe(before);
      } finally {
        release();
      }
      await expect(settings.getByRole('button', {name: 'Download', exact: true})).toBeVisible();
    }
    await atLargeText(page, async () => {
      await animationsSettled(settings);
      await capture(page, `data-${theme}-${width}`);
      await expectSettingsFits(settings);
      await expectNoHorizontalOverflow(page);
      if (phone) expect.soft(await smallTargets(settings)).toEqual([]);
    });

    await page.goto('/settings/integrations');
    const tokens = settings.getByRole('region', {name: 'Access tokens'});
    await expect(tokens.getByTestId('access-token-row')).toHaveCount(1);
    await atLargeText(page, async () => {
      await animationsSettled(settings);
      await capture(page, `integrations-${theme}-${width}`);
      await expectSettingsFits(settings);
      if (phone) expect.soft(await smallTargets(settings)).toEqual([]);

      await tokens.getByRole('button', {name: 'New token'}).click();
      const form = settings.getByRole('region', {name: 'New access token'});
      await expect(form).toBeVisible();
      await capture(page, `new-token-form-${theme}-${width}`);
      await expectSettingsFits(settings);
      if (phone) expect.soft(await smallTargets(form)).toEqual([]);
      await form.getByRole('button', {name: 'Cancel', exact: true}).click();
      await expect(form).toBeHidden();

      await tokens.getByRole('button', {name: `Revoke ${worstToken.name}`}).click();
      const over = overSettings(page);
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
