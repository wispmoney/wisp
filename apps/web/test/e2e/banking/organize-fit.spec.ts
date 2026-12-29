import type {Locator, Page} from '@playwright/test';
import type {TestBankDataRequest} from '@wisp/contracts';
import {
  type BankTransactionTotals,
  TAG_COLORS,
  TAG_NAME_MAX_LENGTH,
  type TagWithCount,
} from '@wisp/contracts';

import {paid} from '../../data/home-bank-data.data';
import {API_URL, expect, organizeSheet, test} from '../../fixtures';
import {fulfillError, holdRequests, mockApi} from '../../utils/api-mocks';
import {pastTheRetries} from '../../utils/clock';
import {
  animationsSettled,
  boxOf,
  expectNoHorizontalOverflow,
  expectPressableAcross44px,
  expectTextInside,
  expectTheme,
  layoutShifts,
  lineCount,
  outside,
  setTextSize,
  storeTheme,
} from '../../utils/layout';
import {countAfterToasts, toasts} from '../../utils/toasts';

test.use({serviceWorkers: 'block'});

const BOTH = `${API_URL}/bank-transactions/totals?**`;

const WORST_TAGS: TagWithCount[] = [
  'W'.repeat(TAG_NAME_MAX_LENGTH),
  'Renovation of the kitchen and bathroom 1',
  'Renovation of the kitchen and bathroom 2',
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

async function expectFits(page: Page, sheet: Locator) {
  await animationsSettled(sheet);
  expect.soft(await outside(sheet, 'a, button, p, h2, h3, li, dd, input')).toEqual([]);
  await expectNoHorizontalOverflow(page);
  if (page.viewportSize()!.width < 1000) await expectPressableAcross44px(sheet);
}

const firstLine = (part: Locator) =>
  part.evaluate((element) => {
    const text = document.createTreeWalker(element, NodeFilter.SHOW_TEXT).nextNode()!;
    const range = document.createRange();
    range.selectNodeContents(text);
    const {top, bottom} = range.getClientRects()[0];
    return (top + bottom) / 2;
  });

const brokenWords = (part: Locator) =>
  part.evaluate((element) => {
    const text = document.createTreeWalker(element, NodeFilter.SHOW_TEXT).nextNode()!;
    const words = [...text.textContent!.matchAll(/\S+/g)];
    const linesOf = ({0: word, index}: RegExpExecArray) => {
      const range = document.createRange();
      range.setStart(text, index);
      range.setEnd(text, index + word.length);
      return range.getClientRects().length;
    };
    return words.filter((word) => linesOf(word) > 1).map(([word]) => word);
  });

const lineSpacing = (part: Locator) =>
  part.evaluate((element) => {
    const text = document.createTreeWalker(element, NodeFilter.SHOW_TEXT).nextNode()!;
    const range = document.createRange();
    range.selectNodeContents(text);
    const tops = [...range.getClientRects()].map(({top}) => top);
    const size = parseFloat(getComputedStyle(text.parentElement!).fontSize);
    return Math.max(0, ...tops.slice(1).map((top, index) => (top - tops[index]) / size));
  });

async function expectWholeNames(sheet: Locator, counts: 'beside' | 'under') {
  await expect(sheet.getByRole('term')).toHaveCount(3);
  const names = await sheet.getByRole('term').all();
  const values = await sheet.getByRole('definition').all();
  for (const [index, name] of names.entries()) {
    await expectTextInside(name);
    expect(await brokenWords(name)).toEqual([]);
    expect(await lineSpacing(name)).toBeLessThan(1.5);
    const [label, value] = [await boxOf(name), await boxOf(values[index])];
    const isFirstLine =
      Math.abs((await firstLine(name)) - (await firstLine(values[index]))) < 3 &&
      label.x + label.width <= value.x;
    const isUnder = label.y + label.height <= value.y;
    expect({beside: isFirstLine, under: isUnder}).toEqual({
      beside: counts === 'beside',
      under: counts === 'under',
    });
  }
}

async function expectCirclesFromEdgeToEdge(sheet: ReturnType<typeof organizeSheet>, line: number) {
  const edge = await boxOf(sheet.commit);
  const circles = await Promise.all(
    (await sheet.root.getByRole('radio').all()).map((color) => boxOf(color.locator('> span'))),
  );
  expect(circles.filter(({y}) => y === circles[0].y)).toHaveLength(line);
  const ends = [circles[0], circles[line - 1]];
  expect(ends[0].x).toBeCloseTo(edge.x, 0);
  expect(ends[1].x + ends[1].width).toBeCloseTo(edge.x + edge.width, 0);
  const gap = (ends[1].x - ends[0].x) / (line - 1);
  for (const [index, {x}] of circles.entries())
    expect(x).toBeCloseTo(edge.x + (index % line) * gap, 0);
}

for (const {width, theme, text, line, counts} of [
  {width: 1280, theme: 'light', text: '100%', line: 8, counts: 'beside'},
  {width: 1000, theme: 'dark', text: '150%', line: 8, counts: 'beside'},
  {width: 390, theme: 'light', text: '100%', line: 8, counts: 'beside'},
  {width: 320, theme: 'light', text: '100%', line: 4, counts: 'beside'},
  {width: 320, theme: 'dark', text: '150%', line: 4, counts: 'under'},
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
      await page.goto('/transactions?organize=tags');
      await expectTheme(page, theme);
      await setTextSize(page, text);
      const sheet = organizeSheet(page);
      await expect(sheet.rows).toHaveCount(WORST_TAGS.length);
      await expectFits(page, sheet.root);
      await sheet.edit(WORST_TAGS[0].name).click();
      await expect(sheet.merge).toBeVisible();
      await expectFits(page, sheet.root);
      await expectCirclesFromEdgeToEdge(sheet, line);
      await sheet.back.click();
      await sheet.edit(WORST_TAGS[1].name).click();
      await sheet.merge.click();
      await expect(sheet.step('Merge into')).toBeVisible();
      await expectFits(page, sheet.root);
      await sheet.root.getByRole('option').first().hover();
      await page.mouse.wheel(0, 9000);
      await expect(sheet.target('Example tag 16')).toBeInViewport({ratio: 1});
      await page.mouse.wheel(0, -9000);
      await sheet.target(WORST_TAGS[2].name).click();
      await expect(sheet.merged).toContainText('149,997 transactions');
      await expect(sheet.commit).toBeInViewport({ratio: 1});
      await expectFits(page, sheet.root);
      await expectWholeNames(sheet.root, counts);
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

  test(`at ${width}px and ${text} text, Merge tags keeps its place while the transactions with both tags are counted, can’t be, and are`, async ({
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
      await expect(sheet.step('Merge tags')).toBeVisible();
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

for (const viewport of [
  {width: 390, height: 844},
  {width: 1480, height: 722},
])
  test(`at ${viewport.width}px, Tags is as low as Edit tag while there are few, with title and Close in one place, and fills the window once there are many`, async ({
    page,
    bankData,
  }) => {
    await bankData(taggedTwice(3));
    await page.setViewportSize(viewport);
    await page.goto('/transactions?organize=tags');
    const sheet = organizeSheet(page);
    const places = async () => {
      await animationsSettled(sheet.root);
      const {y, height} = await boxOf(sheet.root.getByRole('heading', {level: 2}));
      return {
        sheet: await boxOf(sheet.root),
        title: {y, height},
        close: await boxOf(sheet.close),
      };
    };
    await expect(sheet.rows).toHaveCount(2);
    const tags = await places();
    expect(tags.sheet.height).toBeLessThan(viewport.height * 0.7);
    await sheet.edit('Example trip').click();
    await expect(sheet.merge).toBeVisible();
    expect(layoutShifts(tags, await places())).toEqual([]);
    await mockApi<TagWithCount[]>(page, `${API_URL}/tags`, WORST_TAGS);
    await page.goto('/transactions?organize=tags');
    await expect(sheet.rows).toHaveCount(WORST_TAGS.length);
    expect((await places()).sheet.height).toBeGreaterThan(viewport.height - 40);
  });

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

    await failSaving(() => sheet.close.click());
    await expect(toasts(page)).toContainText(said);
    expect(await countAfterToasts(page, toasts(page))).toBe(1);
  });
