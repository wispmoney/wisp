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
import {errorReply, fulfillError, holdRequests, mockApi} from '../../utils/api-mocks';
import {expectLockedOnPausedClock, pastTheRetries, pauseInstalledClock} from '../../utils/clock';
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
import {dropNextStepBack, slowStepsBack} from '../../utils/slow-history';
import {countAfterToasts, toasts} from '../../utils/toasts';

test.use({serviceWorkers: 'block'});

const NAME_TAKEN = {
  status: 409,
  body: {statusCode: 409, code: 'tag_name_taken', message: 'Synthetic failure'},
};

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

async function mergePlaces(sheet: ReturnType<typeof organizeSheet>, {onPhone}: {onPhone: boolean}) {
  const {height, ...corner} = await boxOf(sheet.root);
  const result = await boxOf(sheet.root.getByText('After merging'));
  const {y: commit} = await boxOf(sheet.commit);
  return onPhone ? {corner, result, height, commit} : {corner, result};
}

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
    const places = () => mergePlaces(sheet, {onPhone: width < 1000});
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

const placesOf = async (sheet: ReturnType<typeof organizeSheet>) => {
  await animationsSettled(sheet.root);
  const {y, height} = await boxOf(sheet.root.getByRole('heading', {level: 2}));
  return {title: {y, height}, close: await boxOf(sheet.close)};
};

const roomUnderContent = (sheet: Locator) =>
  sheet.evaluate((root) => {
    const view = root.querySelector('[role=group]')!;
    const ends = [...view.querySelectorAll('p, dd, button, input')]
      .filter((part) => part.checkVisibility({visibilityProperty: true}))
      .map((part) => part.getBoundingClientRect().bottom);
    return view.getBoundingClientRect().bottom - Math.max(...ends);
  });

test('on a computer, every step of a tag ends where its content does, with title and Close in one place, and Tags fills the window once there are many', async ({
  page,
  bankData,
}) => {
  await bankData(taggedTwice(3));
  await page.setViewportSize({width: 1480, height: 722});
  await page.goto('/transactions?organize=tags');
  const sheet = organizeSheet(page);
  await expect(sheet.rows).toHaveCount(2);
  const places = await placesOf(sheet);
  const expectEndsAtContent = async (title: string) => {
    await expect(sheet.step(title)).toBeVisible();
    expect(layoutShifts(places, await placesOf(sheet))).toEqual([]);
    expect(await roomUnderContent(sheet.root)).toBeLessThanOrEqual(40);
  };
  await expectEndsAtContent('Tags');
  await sheet.newTag.click();
  await expectEndsAtContent('New tag');
  await sheet.back.click();
  await sheet.edit('Example trip').click();
  await expectEndsAtContent('Edit tag');
  await sheet.remove.click();
  await expectEndsAtContent('Delete tag');
  await sheet.back.click();
  await sheet.merge.click();
  await sheet.target('Example town').click();
  await expect(sheet.root).toContainText('3 transactions have both tags.');
  await expectEndsAtContent('Merge tags');
  await mockApi<TagWithCount[]>(page, `${API_URL}/tags`, WORST_TAGS);
  await page.goto('/transactions?organize=tags');
  await expect(sheet.rows).toHaveCount(WORST_TAGS.length);
  await animationsSettled(sheet.root);
  expect((await boxOf(sheet.root)).height).toBeGreaterThan(722 - 40);
});

test('on a phone, every step of a tag has the full height, with title and Close in one place and its button at the bottom', async ({
  page,
  bankData,
}) => {
  await bankData(taggedTwice(3));
  await page.setViewportSize({width: 390, height: 844});
  await page.goto('/transactions?organize=tags');
  const sheet = organizeSheet(page);
  await expect(sheet.rows).toHaveCount(2);
  const places = async () => ({...(await placesOf(sheet)), sheet: await boxOf(sheet.root)});
  const tags = await places();
  expect(tags.sheet.height).toBeGreaterThan(844 - 40);
  const expectSamePlaces = async (title: string) => {
    await expect(sheet.step(title)).toBeVisible();
    expect(layoutShifts(tags, await places())).toEqual([]);
  };
  await sheet.edit('Example trip').click();
  await expectSamePlaces('Edit tag');
  const save = await boxOf(sheet.commit);
  expect(save.y + save.height).toBeGreaterThan(844 - 40);
  await sheet.remove.click();
  await expectSamePlaces('Delete tag');
  expect(layoutShifts(save, await boxOf(sheet.commit))).toEqual([]);
  await sheet.back.click();
  await sheet.merge.click();
  await expectSamePlaces('Merge into');
  await sheet.target('Example town').click();
  await expectSamePlaces('Merge tags');
  expect(layoutShifts(save, await boxOf(sheet.commit))).toEqual([]);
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
  await expect(toasts(page)).toHaveText(
    "Couldn't create the tag.You already have a tag named Example trip.",
  );
  await expect(sheet.root).toBeHidden();
  expect(await countAfterToasts(page, toasts(page))).toBe(1);
});

test.describe('while a step back that Close asked for never comes', () => {
  for (const {answer, reply, shown} of [
    {
      answer: 'a refused save',
      reply: {status: 500, times: 1},
      shown: (sheet: ReturnType<typeof organizeSheet>) =>
        expect(sheet.failure).toHaveText("Couldn't create the tag. Try again."),
    },
    {
      answer: 'a saved tag',
      reply: {times: 0},
      shown: (sheet: ReturnType<typeof organizeSheet>) =>
        expect(sheet.edit('Example trip')).toBeVisible(),
    },
  ])
    test(`${answer} is shown after a second, and the form stays locked until then`, async ({
      page,
      bankData,
    }) => {
      await bankData({
        accounts: [{transactions: [paid('2026-10-10', '-9.00', 'Example Bar', 'EATING_OUT')]}],
      });
      await page.clock.install();
      await page.goto('/transactions');
      const sheet = organizeSheet(page);
      await sheet.openTags();
      await sheet.newTag.click();
      await sheet.name.fill('Example trip');
      await animationsSettled(sheet.root);
      await errorReply(page, `${API_URL}/tags`, {method: 'POST', ...reply});
      const release = await holdRequests(page, `${API_URL}/tags`, {method: 'POST'});
      await dropNextStepBack(page);
      await pauseInstalledClock(page);
      const answered = page.waitForResponse(
        (answer) => answer.request().method() === 'POST' && answer.url() === `${API_URL}/tags`,
      );
      try {
        await sheet.commit.click();
        await expect.poll(() => release.held.length).toBe(1);
        await sheet.close.click();
      } finally {
        release();
      }
      await (await answered).finished();
      await expectLockedOnPausedClock(page, sheet.commit, 'aria-busy');
      await sheet.name.press('Enter');
      await page.clock.runFor(1_000);
      await page.clock.resume();
      await shown(sheet);
      expect(release.held).toHaveLength(1);
      expect(await countAfterToasts(page, toasts(page))).toBe(0);
    });
});
