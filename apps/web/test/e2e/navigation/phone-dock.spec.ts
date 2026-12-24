import type {Page} from '@playwright/test';

import {expect, home, rowParts, sidebar, test, transactionList} from '../../fixtures';
import {addHistory} from '../../utils/app-shell';
import {tabTo} from '../../utils/keyboard';
import {
  animationsSettled,
  boxOf,
  expectLoaded,
  layoutShifts,
  pageScroller,
} from '../../utils/layout';

const FULL = 58;
const SMALL = 52.2;

const dockParts = (page: Page) => {
  const {navigation} = sidebar(page);
  return {
    navigation,
    surface: navigation.locator('[data-dock-surface]'),
    highlight: navigation.locator('[data-tab-highlight]'),
    label: navigation.getByText('Trends', {exact: true}),
    count: navigation.getByText('3', {exact: true}).first(),
  };
};

const scrollInSteps = (page: Page, distances: number[]) =>
  pageScroller(page).evaluate(async (scroller, distances) => {
    const frame = () => new Promise((resolve) => requestAnimationFrame(resolve));
    for (const distance of distances) {
      scroller.scrollBy(0, distance);
      await frame();
    }
    await frame();
  }, distances);

const steps = (distance: number) =>
  Array<number>(Math.abs(distance) / 10).fill(10 * Math.sign(distance));

const surfaceHeight = async (page: Page) => {
  const {navigation, surface} = dockParts(page);
  await animationsSettled(navigation);
  return (await boxOf(surface)).height;
};

async function expectSize(page: Page, height: number) {
  await expect.poll(() => surfaceHeight(page)).toBeCloseTo(height, 1);
  await expect(dockParts(page).label).toHaveCSS('opacity', height === FULL ? '1' : '0');
}

const highlightBox = (page: Page) =>
  dockParts(page).highlight.evaluate((highlight) => {
    const {left, top, bottom} = highlight.getBoundingClientRect();
    const {right} = highlight.querySelector('span')!.getBoundingClientRect();
    return {x: left, y: top, width: right - left, height: bottom - top};
  });

async function expectHighlightBehind(page: Page, name: string) {
  await animationsSettled(dockParts(page).navigation);
  await expect
    .poll(async () => layoutShifts(await boxOf(sidebar(page).item(name)), await highlightBox(page)))
    .toEqual([]);
}

test.use({
  timezoneId: 'Europe/Amsterdam',
  hasTouch: true,
  viewport: {width: 390, height: 844},
});

test.describe('over a list', () => {
  test.beforeEach(async ({page, bankData}) => {
    await addHistory(page, bankData);
    await page.goto('/transactions');
    await expect(transactionList(page).rows.first()).toBeVisible();
    await expectLoaded(page);
  });

  test('scrolling down shrinks the dock to its icons and count in the middle, and scrolling up a little brings the names back, with every tab in place', async ({
    page,
  }) => {
    const {navigation, surface, count} = dockParts(page);
    const links = navigation.getByRole('link');
    const tabs = async () => Promise.all((await links.all()).map(boxOf));
    const inPlace = async () => ({dock: await boxOf(navigation), tabs: await tabs()});
    const before = await inPlace();
    await expectSize(page, FULL);

    await scrollInSteps(page, steps(100));
    await expectSize(page, FULL);
    await scrollInSteps(page, steps(100));
    await expectSize(page, SMALL);
    expect(layoutShifts(before, await inPlace())).toEqual([]);
    expect(before.tabs.map(({height}) => height)).toEqual([48, 48, 48, 48]);
    await expect(count).toBeVisible();
    await expect(links.nth(1)).toHaveAccessibleName('Transactions, 3 uncategorized');
    const [bar, icon] = [await boxOf(surface), await boxOf(links.first().locator('svg'))];
    expect(icon.y + icon.height / 2).toBeCloseTo(bar.y + bar.height / 2, 0);
    expect(bar.y + bar.height).toBeCloseTo(before.dock.y + before.dock.height, 1);

    await scrollInSteps(page, [-10, -10, 10, -10, 10, -10]);
    await expectSize(page, SMALL);
    await scrollInSteps(page, steps(-40));
    await expectSize(page, FULL);
    await scrollInSteps(page, [10, 10, -10, 10, 10, -10]);
    await expectSize(page, FULL);
  });

  test('a list that grows or shrinks leaves the dock as it is, until the page is near its top', async ({
    page,
  }) => {
    const addAbove = (height: number) =>
      pageScroller(page).evaluate((scroller, height) => {
        const room = scroller.firstElementChild as HTMLElement;
        room.style.paddingTop = `${height}px`;
        scroller.scrollBy(0, height);
      }, height);
    await scrollInSteps(page, steps(100));
    await addAbove(400);
    await scrollInSteps(page, [0]);
    await expectSize(page, FULL);

    await scrollInSteps(page, steps(60));
    await expectSize(page, SMALL);
    const shorten = (height: number) =>
      pageScroller(page).evaluate((scroller, height) => {
        const content = scroller.firstElementChild as HTMLElement;
        content.style.maxHeight = `${height}px`;
        content.style.overflow = 'hidden';
      }, height);
    await shorten(1200);
    await expect
      .poll(() => pageScroller(page).evaluate((scroller) => scroller.scrollTop))
      .toBeLessThan(400);
    await scrollInSteps(page, [0]);
    await expectSize(page, SMALL);
    await shorten(800);
    await scrollInSteps(page, [0]);
    await expectSize(page, FULL);
  });

  test('a tab pressed while the dock shrinks opens its page with the full dock, and so does going back to a scrolled page', async ({
    page,
  }) => {
    await scrollInSteps(page, steps(300));
    await sidebar(page).item('Home').tap();
    await expect(home(page).figure).toBeVisible();
    await expectLoaded(page);
    await expectSize(page, FULL);
    await scrollInSteps(page, steps(300));
    await expectSize(page, SMALL);
    await page.goBack();
    await expect(transactionList(page).rows.first()).toBeAttached();
    await expect
      .poll(() => pageScroller(page).evaluate((scroller) => scroller.scrollTop))
      .toBe(300);
    await scrollInSteps(page, [0]);
    await expectSize(page, FULL);
    await scrollInSteps(page, steps(60));
    await expectSize(page, SMALL);
  });

  test('a control the keyboard reaches is scrolled clear of the dock', async ({page}) => {
    test.setTimeout(20_000);
    await rowParts(transactionList(page).rows.first()).open.focus();
    const overDock = [];
    for (let stop = 0; stop < 20; stop++) {
      await page.keyboard.press('Tab');
      await scrollInSteps(page, [0]);
      overDock.push(
        await page.evaluate(() => {
          const dock = document.querySelector('nav[aria-label="Primary"]')!;
          const focused = document.activeElement!.getBoundingClientRect();
          return dock.getBoundingClientRect().top - focused.bottom;
        }),
      );
    }
    expect(overDock.filter((room) => room < 0)).toEqual([]);
  });

  test('keyboard focus in the dock brings its names back', async ({page}) => {
    await scrollInSteps(page, steps(300));
    await expectSize(page, SMALL);
    await tabTo(sidebar(page).item('Trends'));
    await expectSize(page, FULL);
  });
});

for (const {name, height, reducedMotion} of [
  {name: 'with reduced motion', height: 844, reducedMotion: 'reduce'},
  {name: 'in a very short window', height: 280, reducedMotion: 'no-preference'},
] as const)
  test(`${name}, the dock keeps its size and names while the page scrolls`, async ({
    page,
    bankData,
  }) => {
    await page.emulateMedia({reducedMotion});
    await page.setViewportSize({width: 390, height});
    await addHistory(page, bankData);
    await page.goto('/transactions');
    await expect(transactionList(page).rows.first()).toBeVisible();
    await scrollInSteps(page, steps(400));
    await expectSize(page, FULL);
  });

for (const {width, height} of [
  {width: 320, height: 640},
  {width: 390, height: 844},
  {width: 768, height: 900},
])
  test(`at ${width}px the end of every page scrolls clear of the dock`, async ({
    page,
    bankData,
  }) => {
    test.setTimeout(30_000);
    await page.setViewportSize({width, height});
    await addHistory(page, bankData);
    for (const path of ['/', '/transactions', '/trends', '/upcoming', '/accounts', '/help']) {
      await page.goto(path);
      await expect(page.getByRole('heading', {level: 1})).toBeVisible();
      await expectLoaded(page);
      await expect(async () => {
        const overDock = await pageScroller(page).evaluate((scroller) => {
          scroller.scrollTo(0, scroller.scrollHeight);
          const dock = document.querySelector('nav[aria-label="Primary"]')!;
          const ends = [...scroller.querySelectorAll('a, button, p, h2, li')]
            .filter((element) => element.checkVisibility())
            .map((element) => element.getBoundingClientRect().bottom);
          const isAtEnd = scroller.scrollTop + scroller.clientHeight >= scroller.scrollHeight - 1;
          return isAtEnd && dock.getBoundingClientRect().top - Math.max(...ends);
        });
        expect(overDock, path).toBeGreaterThan(0);
      }).toPass();
    }
  });

test.describe('the highlight', () => {
  test.beforeEach(async ({page, bankData}) => {
    await addHistory(page, bankData);
    await page.goto('/');
    await expect(home(page).figure).toBeVisible();
    await expectLoaded(page);
  });

  const slides = (page: Page) =>
    dockParts(page).highlight.evaluate(
      (highlight) => highlight.getAnimations({subtree: true}).length,
    );
  const holdSlidesAt = (page: Page, time: number) =>
    dockParts(page).highlight.evaluate((highlight, time) => {
      for (const slide of highlight.getAnimations({subtree: true})) {
        slide.pause();
        slide.currentTime = time;
      }
    }, time);
  const finishSlides = (page: Page) =>
    dockParts(page).highlight.evaluate((highlight) => {
      for (const slide of highlight.getAnimations({subtree: true})) slide.finish();
    });

  test('slides behind the pressed tab, and a second press sends it on from where it is', async ({
    page,
  }) => {
    const {item} = sidebar(page);
    await expectHighlightBehind(page, 'Home');
    const start = await highlightBox(page);

    await item('Upcoming').tap();
    await expect(item('Upcoming')).toHaveAttribute('aria-current', 'page');
    await holdSlidesAt(page, 60);
    const midway = await highlightBox(page);
    expect(midway.x).toBeGreaterThan(start.x + 5);
    expect(midway.x).toBeLessThan((await boxOf(item('Upcoming'))).x - 5);

    await item('Transactions').tap();
    await expect(item('Transactions')).toHaveAttribute('aria-current', 'page');
    await holdSlidesAt(page, 0);
    expect(layoutShifts(midway, await highlightBox(page))).toEqual([]);
    await finishSlides(page);
    await expectHighlightBehind(page, 'Transactions');
  });

  test('is absent on a page without a tab, and stands behind the next tab at once', async ({
    page,
  }) => {
    const {item, settings} = sidebar(page);
    const {highlight} = dockParts(page);
    await settings.tap();
    await expect(page).toHaveURL(/\/settings$/);
    await expect(highlight).toBeHidden();
    await page.goBack();
    await expect(highlight).toBeVisible();
    expect(await slides(page)).toBe(0);
    await expectHighlightBehind(page, 'Home');

    await page.goto('/help');
    await expect(page.getByRole('heading', {level: 1})).toBeVisible();
    await expect(highlight).toBeHidden();
    await item('Trends').tap();
    await expect(highlight).toBeVisible();
    expect(await slides(page)).toBe(0);
    await expectHighlightBehind(page, 'Trends');
  });

  test('changes place at once with reduced motion', async ({page}) => {
    await page.emulateMedia({reducedMotion: 'reduce'});
    const {item} = sidebar(page);
    await item('Upcoming').tap();
    await expect(item('Upcoming')).toHaveAttribute('aria-current', 'page');
    expect(await slides(page)).toBe(0);
    await expectHighlightBehind(page, 'Upcoming');
  });
});
