import type {Locator, Page} from '@playwright/test';

import {history} from '../../data/test-bank-data.data';
import {
  bulkEditing,
  expect,
  filterPanel,
  loginSettings,
  settingsDialog,
  test,
  transactionDetails,
  transactionList,
} from '../../fixtures';
import {
  recordLayer,
  recordSlideInSteps,
  recordedSlide,
  settledLayerFrames,
} from '../../utils/layer-frames';
import {animationsSettled, boxOf, layoutShifts, openPhoneKeyboard} from '../../utils/layout';
import {openHistory} from '../../utils/transaction-filters';

const PHONE = {width: 390, height: 844};

test.use({timezoneId: 'Europe/Amsterdam', viewport: PHONE, hasTouch: true});

type Sheet = {
  title: string;
  open: (page: Page) => Promise<Locator>;
  steps: {to: string; go: (page: Page) => Promise<void>}[];
};

const SHEETS: Sheet[] = [
  {
    title: 'Filters',
    open: async (page) => {
      const {trigger, root} = filterPanel(page);
      await trigger.click();
      return root;
    },
    steps: [
      {to: 'Amount', go: (page) => filterPanel(page).facet('Amount').click()},
      {to: 'Filters', go: (page) => filterPanel(page).back.click()},
      {to: 'Category', go: (page) => filterPanel(page).facet('Category').click()},
    ],
  },
  {
    title: 'a transaction',
    open: async (page) => {
      await transactionList(page).rows.first().click();
      return transactionDetails(page).root;
    },
    steps: [
      {to: 'Note', go: (page) => transactionDetails(page).note.click()},
      {to: 'Transaction', go: (page) => transactionDetails(page).back.click()},
      {to: 'Category', go: (page) => transactionDetails(page).category.click()},
    ],
  },
  {
    title: 'a new category for several transactions',
    open: async (page) => {
      const bulk = bulkEditing(page);
      await bulk.start();
      await bulk.all.click();
      await bulk.category.click();
      return bulk.sheet;
    },
    steps: [
      {to: 'Review changes', go: (page) => bulkEditing(page).option('Groceries').click()},
      {
        to: 'Change category',
        go: (page) => bulkEditing(page).sheet.getByRole('button', {name: 'Back'}).click(),
      },
    ],
  },
];

for (const {title, open, steps} of SHEETS)
  test(`on a phone, every step of ${title} has the full height, with title and Close in one place, also above a keyboard`, async ({
    page,
    bankData,
  }) => {
    await bankData({accounts: [{transactions: history()}]});
    await openHistory(page, PHONE);
    const sheet = await open(page);
    const heading = sheet.getByRole('heading', {level: 2});
    const places = async () => {
      await animationsSettled(sheet);
      const {y, height} = await boxOf(heading);
      return {
        sheet: await boxOf(sheet),
        title: {y, height},
        close: await boxOf(sheet.getByRole('button', {name: 'Close', exact: true})),
      };
    };
    const first = await places();
    expect(first.sheet.height).toBeGreaterThan(PHONE.height - 40);
    for (const {to, go} of steps) {
      await go(page);
      await expect(heading).toHaveText(to);
      expect(layoutShifts(first, await places()), to).toEqual([]);
    }
    await sheet.getByRole('combobox').tap();
    await openPhoneKeyboard(page, 500);
    await expect.poll(async () => (await boxOf(sheet)).height).toBeLessThan(500);
    const typing = await places();
    expect(layoutShifts([first.title, first.close], [typing.title, typing.close])).toEqual([]);
    expect(typing.sheet.y + typing.sheet.height).toBeLessThanOrEqual(500);
  });

const inBetween = (tops: number[]) => {
  const [from, to] = [tops[0], tops[tops.length - 1]];
  return new Set(tops.filter((top) => top > Math.min(from, to) + 1 && top < Math.max(from, to) - 1))
    .size;
};

const goesOneWay = (tops: number[]) => {
  const moves = tops.slice(1).map((top, index) => top - tops[index]);
  return moves.every((move) => move <= 0.5) || moves.every((move) => move >= -0.5);
};

const FORMS = [
  {
    form: 'Two-factor authentication',
    row: /^Two-factor authentication /,
    way: 'up',
    fill: () => Promise.resolve(),
    next: 'Continue',
    then: 'Turn on',
  },
  {
    form: 'Change email',
    row: /^Email /,
    way: 'down',
    fill: (page: Page) => loginSettings(page).newEmail.fill('new@example.com'),
    next: 'Send confirmation link',
    then: 'Done',
  },
];
const MOTIONS = [
  {motion: 'no-preference', between: 3, most: Infinity},
  {motion: 'reduce', between: 0, most: 0},
] as const;

for (const {form, row, way, fill, next, then} of FORMS)
  for (const {motion, between, most} of MOTIONS)
    test(`on a phone with motion set to ${motion}, ${form} goes ${way} to the height of its next step while its button stays in place`, async ({
      page,
      freshAccount,
    }) => {
      await page.emulateMedia({reducedMotion: motion});
      await page.goto('/settings/login');
      await page.getByRole('button', {name: row}).click();
      const sheet = settingsDialog(page).form(form);
      await fill(page);
      await sheet.getByLabel('Current password', {exact: true}).fill(freshAccount.password);
      await animationsSettled(sheet);
      await recordLayer(page);
      await recordSlideInSteps(page);
      await sheet.getByRole('button', {name: next, exact: true}).click();
      await expect(sheet.getByRole('button', {name: then, exact: true})).toBeVisible();
      const frames = await settledLayerFrames(page, {inNextStep: true});
      const slide = await recordedSlide(page);
      const tops = frames.map(({top}) => top);
      const feet = [...slide.feet, ...frames.map(({footBottom}) => footBottom!)];
      expect(Math.sign(tops[tops.length - 1] - tops[0])).toBe({up: -1, down: 1}[way]);
      expect(goesOneWay(tops), String(tops)).toBe(true);
      const ends = [tops[0], tops[tops.length - 1]];
      expect(goesOneWay(slide.tops), String(slide.tops)).toBe(true);
      expect(inBetween([ends[0], ...slide.tops, ends[1]]), String(slide.tops)).toBe(between);
      expect(inBetween(tops), String(tops)).toBeLessThanOrEqual(most);
      expect(Math.max(...feet) - Math.min(...feet), String(feet)).toBeLessThanOrEqual(1);
    });
