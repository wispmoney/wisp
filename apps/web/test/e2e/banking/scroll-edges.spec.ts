import type {Locator, Page} from '@playwright/test';

import {TODAY, shopRow} from '../../data/test-bank-data.data';
import {
  addDataPage,
  categorizeWalk,
  expect,
  sidebar,
  test,
  transactionDetails,
  transactionList,
  transactionRow,
} from '../../fixtures';
import {nextFrames} from '../../utils/bank-refresh';
import {animationsSettled, boxOf, scrollPlace, wheelPage} from '../../utils/layout';
import {coloursIn, isLike} from '../../utils/pixels';

const A_TENTH = 25.5;
const STEPS = 20;
const WHOLE_PIXELS_EVERY = 8;

test.beforeEach(async ({page, bankData}) => {
  await bankData({
    accounts: [
      {
        transactions: Array.from({length: 40}, (_, index) =>
          shopRow(index, `2026-11-${String(10 - Math.floor(index / 5)).padStart(2, '0')}`, {
            description: `Example Market ${index + 1}`,
            category: 'NEEDS_REVIEW',
            categorySuggestions: ['GROCERIES', 'SHOPPING', 'EATING_OUT'],
          }),
        ),
      },
    ],
  });
  await page.clock.setFixedTime(TODAY);
});

async function changeAboveEdge(page: Page, pinned: Locator, turn: number) {
  const {contentTop: y} = await scrollPlace(pinned);
  const {x} = await boxOf(pinned);
  const dots = await page.evaluate(() => devicePixelRatio);
  const top = Math.floor(y / WHOLE_PIXELS_EVERY) * WHOLE_PIXELS_EVERY;
  const clip = {x: Math.ceil(x), y: top, width: 240, height: WHOLE_PIXELS_EVERY};
  const rowsToEdge = Math.floor(y * dots) - top * dots + 1;
  const edge = async () =>
    (await coloursIn(page, clip)).slice(0, Math.round(clip.width * dots) * rowsToEdge);
  const before = await edge();
  const places = new Set<number>();
  let change = 0;
  for (let step = 0; step < STEPS; step++) {
    await page.mouse.wheel(0, turn);
    const now = await edge();
    places.add((await scrollPlace(pinned)).scrolled);
    for (const [i, pixel] of now.entries())
      for (const [at, channel] of pixel.entries())
        change = Math.max(change, Math.abs(channel - before[i][at]));
  }
  expect(places.size).toBeGreaterThan(STEPS / 2);
  return change;
}

for (const {viewport, deviceScaleFactor} of [
  {viewport: {width: 412, height: 915}, deviceScaleFactor: 2.625},
  {viewport: {width: 1440, height: 900}, deviceScaleFactor: 1.25},
])
  test.describe(`on a ${viewport.width}px screen with ${deviceScaleFactor} dots per pixel`, () => {
    test.use({viewport, deviceScaleFactor});

    test('nothing shows above the slim bar of Categorize as the categories scroll', async ({
      page,
    }) => {
      test.slow();
      await page.goto('/transactions?uncategorized=true&oneByOne=true');
      const walk = categorizeWalk(page);
      await walk.allCategories.click();
      await expect(walk.search).toBeVisible();
      await walk.categories.hover();
      await page.mouse.wheel(0, 2000);
      await expect(walk.slimBar).toHaveCSS('opacity', '1');
      await animationsSettled(walk.root);
      expect(await changeAboveEdge(page, walk.slimBar, -7)).toBeLessThan(A_TENTH);
    });

    test('nothing shows above the search of Transactions as the rows scroll', async ({page}) => {
      test.slow();
      await page.goto('/transactions');
      const row = transactionRow(page, 'Example Market 3').root;
      await expect(row).toBeVisible();
      await row.hover();
      await page.mouse.wheel(0, 400);
      const search = page.getByRole('searchbox', {name: 'Search transactions'});
      await expect.poll(async () => (await scrollPlace(search)).scrolled).toBeGreaterThan(300);
      await animationsSettled(page.getByRole('main'));
      expect(await changeAboveEdge(page, search, 7)).toBeLessThan(A_TENTH);
    });
  });

const FADE = 24;

async function fadeAt(inside: Locator, fades: Locator, to: number | 'near the end') {
  await inside.evaluate(async (element, to) => {
    let scroller = element.parentElement!;
    while (!/auto|scroll/.test(getComputedStyle(scroller).overflowY))
      scroller = scroller.parentElement!;
    const from = scroller.scrollTop;
    // WebKit: sends the scroll event several frames after the position changes.
    const told = new Promise((resolve) =>
      scroller.addEventListener('scroll', resolve, {once: true}),
    );
    scroller.scrollTop =
      to === 'near the end' ? scroller.scrollHeight - scroller.clientHeight - 40 : to;
    if (scroller.scrollTop !== from) await told;
    await new Promise((resolve) =>
      requestAnimationFrame(() => requestAnimationFrame(() => resolve(null))),
    );
  }, to);
  const boxes = await fades.evaluateAll((elements) =>
    elements
      .filter((element) => element.hasAttribute('data-on') && element.checkVisibility())
      .map((element) => element.getBoundingClientRect())
      .map(({top, height}) => ({at: top, depth: height})),
  );
  expect(boxes.length).toBeLessThanOrEqual(1);
  return boxes.length ? boxes[0] : undefined;
}

const footOf = (pinned: Locator) =>
  pinned.evaluate((part) => part.closest('.pinned-paper')!.getBoundingClientRect().bottom);

async function expectFadeUnder(pinned: Locator, fades: Locator, scrolled: number) {
  const fade = (await fadeAt(pinned, fades, scrolled))!;
  expect(Math.abs(fade.at - (await footOf(pinned)))).toBeLessThanOrEqual(1);
  expect(Math.abs(fade.depth - Math.min(scrolled, FADE))).toBeLessThanOrEqual(1);
}

test.describe('on a phone', () => {
  test.use({viewport: {width: 390, height: 640}});

  test("the Category sheet's list fades in under its search as it scrolls, and the arrow keys keep the marked category clear of the fade", async ({
    page,
  }) => {
    await page.goto('/transactions');
    await transactionRow(page, 'Example Market 3').root.click();
    const details = transactionDetails(page);
    await details.category.click();
    await expect(details.findCategory).toBeVisible();
    await animationsSettled(details.root);
    const fades = details.root.locator('[data-scroll-edge]');
    expect(await fadeAt(details.findCategory, fades, 0)).toBeUndefined();
    await expectFadeUnder(details.findCategory, fades, 8);
    await expectFadeUnder(details.findCategory, fades, 120);

    await details.findCategory.focus();
    for (let step = 0; step < 16; step++) await page.keyboard.press('ArrowDown');
    const marked = details.root.locator('[role=option][data-highlighted]');
    for (let step = 0; step < 10; step++) {
      await page.keyboard.press('ArrowUp');
      const clear = (await footOf(details.findCategory)) + FADE;
      await expect.poll(async () => (await boxOf(marked)).y).toBeGreaterThanOrEqual(clear);
    }
  });

  test('Escape in a transaction’s details leaves the list where it was, with its row partly under the search', async ({
    page,
  }) => {
    await page.goto('/transactions');
    const {toolbar} = transactionList(page);
    const row = transactionRow(page, 'Example Market 13').open;
    const underSearch = async () => {
      const [bar, box] = await Promise.all([toolbar, row].map(boxOf));
      return bar.y + bar.height - box.y;
    };
    await wheelPage(page.getByRole('main'), 200);
    await wheelPage(page.getByRole('main'), 10 - (await underSearch()));
    expect(await underSearch()).toBeCloseTo(10, 0);
    const {x, y, width, height} = await boxOf(row);
    await page.mouse.click(x + width / 2, y + height - 6);
    const details = transactionDetails(page);
    await animationsSettled(details.root);
    await page.keyboard.press('Escape', {delay: 100});
    await expect(details.root).toBeHidden();
    await expect(row).toBeFocused();
    await nextFrames(page);
    expect((await boxOf(row)).y).toBeCloseTo(y, 0);
  });

  test('all categories in Categorize fade under their search, below the slim bar', async ({
    page,
  }) => {
    await page.goto('/transactions?uncategorized=true&oneByOne=true');
    const walk = categorizeWalk(page);
    await walk.allCategories.click();
    await expect(walk.search).toBeVisible();
    await animationsSettled(walk.root);
    const fade = await fadeAt(walk.search, walk.root.locator('[data-scroll-edge]'), 'near the end');
    await expect(walk.slimBar).toHaveCSS('opacity', '1');
    expect(Math.abs(fade!.at - (await footOf(walk.search)))).toBeLessThanOrEqual(1);
    expect(fade!.depth).toBeCloseTo(FADE, 0);
    await expect(walk.slimBar).toHaveCSS('border-bottom-width', '0px');
  });

  test('the slim bar of Categorize holds the fade only once it shows, also when scrolling stops right then', async ({
    page,
  }) => {
    await page.goto('/transactions?uncategorized=true&oneByOne=true');
    const walk = categorizeWalk(page);
    await walk.allCategories.click();
    await expect(walk.search).toBeVisible();
    await animationsSettled(walk.root);
    const early = (await fadeAt(walk.search, walk.root.locator('[data-scroll-edge]'), 8))!;
    const slimFoot = () => walk.slimBar.evaluate((bar) => bar.getBoundingClientRect().bottom);
    expect(early.at, 'a hidden bar holds no fade').toBeLessThan((await slimFoot()) - 1);
    await walk.slimBar.evaluate(async (bar) => {
      let scroller = bar.parentElement!;
      while (!/auto|scroll/.test(getComputedStyle(scroller).overflowY))
        scroller = scroller.parentElement!;
      while (bar.classList.contains('pointer-events-none')) {
        scroller.scrollTop += 4;
        await new Promise((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(() => resolve(null))),
        );
      }
    });
    const foot = await slimFoot();
    await expect
      .poll(() =>
        walk.root
          .locator('[data-scroll-edge][data-on]')
          .evaluateAll((all) => Math.max(...all.map((fade) => fade.getBoundingClientRect().top))),
      )
      .toBeGreaterThanOrEqual(foot - 1);
  });

  test('in Add data the page fades under its top row, and the banks under their search once it is pinned below that row', async ({
    page,
  }) => {
    await page.goto('/accounts');
    await sidebar(page).addData.click();
    const add = addDataPage(page);
    await add.importStatements.click();
    await expect(add.heading('Find your bank')).toBeVisible();
    await animationsSettled(add.root);
    const fades = page.locator('[data-scroll-edge]');
    expect(await fadeAt(add.back, fades, 0)).toBeUndefined();
    await expectFadeUnder(add.back, fades, 8);
    await expectFadeUnder(add.bankSearch, fades, 400);
  });

  test('with more contrast, a line stands under the header of a scrolled page', async ({page}) => {
    await page.emulateMedia({contrast: 'more'});
    await page.goto('/');
    await expect(page.getByRole('heading', {level: 1})).toBeVisible();
    await animationsSettled(page.getByRole('main'));
    const line = page.locator('main > [data-scroll-edge="under"]');
    const {at} = (await fadeAt(page.getByRole('heading', {level: 1}), line, 120))!;
    const rule = await line.evaluate((element) =>
      getComputedStyle(element)
        .borderTopColor.match(/[\d.]+/g)!
        .map(Number),
    );
    const pixels = await coloursIn(page, {x: 4, y: Math.floor(at), width: 40, height: 1});
    expect(pixels.every((pixel) => isLike(pixel, rule.slice(0, 3)))).toBe(true);
  });
});
