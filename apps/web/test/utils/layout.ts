import {Locator, Page, expect} from '@playwright/test';

/** Returns the element's bounding box, failing the test if the element is not rendered. */
export async function boxOf(locator: Locator) {
  const box = await locator.boundingBox();
  expect(box).not.toBeNull();
  return box!;
}

/** Expects a phone sub-page's header: its title centred on the screen, back in place of the logo and header actions. */
export async function expectSubPageHeader(page: Page, title: string) {
  const header = page.getByTestId('app-phone-header');
  const heading = header.getByRole('heading', {level: 1});
  await expect(heading).toHaveText(title);
  const text = await heading.evaluate((el) => {
    const range = document.createRange();
    range.selectNodeContents(el);
    const rect = range.getBoundingClientRect();
    return {centre: (rect.left + rect.right) / 2, screen: document.documentElement.clientWidth / 2};
  });
  expect(Math.abs(text.centre - text.screen)).toBeLessThanOrEqual(1);
  await expect(header.getByTestId('sub-page-back')).toBeVisible();
  await expect(header.getByRole('link', {name: 'Wisp home'})).toBeHidden();
  await expect(header.getByRole('link', {name: 'Settings', exact: true})).toBeHidden();
}

/** Waits until no part of `scope` is still loading (`aria-busy`), so checks see the loaded layout, not placeholders. */
export async function expectLoaded(scope: Page | Locator) {
  if (!('goto' in scope)) {
    await expect(scope).toBeVisible();
    await expect(scope).not.toHaveAttribute('aria-busy', 'true');
  }
  await expect(scope.locator('[aria-busy="true"]')).toHaveCount(0);
}

/**
 * Waits until `scope` has no finite animation left running (open, fold or slide), so boxes read
 * afterwards come from one settled frame. Polls rather than awaiting `finished`, which WebKit
 * rejects when an animation is cancelled; endless ones such as spinners are ignored.
 */
export async function animationsSettled(scope: Locator) {
  await expect
    .poll(() =>
      scope.evaluate(
        (element) =>
          element
            .getAnimations({subtree: true})
            .filter((animation) => animation.effect?.getTiming().iterations !== Infinity).length,
      ),
    )
    .toBe(0);
}

/**
 * Drags an open phone drawer down by its handle with a finger and lets go, the way a person closes it, then expects it
 * gone. Touches go through Chromium's DevTools protocol, so other browsers close it with Escape instead. The drawer
 * ignores drags for half a second after it opens, so a swipe that comes too early is made again.
 */
export async function swipeDrawerDown(page: Page, drawer: Locator) {
  // Touches need Chromium's DevTools protocol; elsewhere the swipe is skipped and Escape closes the drawer, so the flow
  // goes on.
  if (page.context().browser()?.browserType().name() !== 'chromium') {
    // Pressed before the drawer is open, Escape would close whatever lies under it.
    await expect(drawer).toBeVisible();
    await animationsSettled(drawer);
    await page.keyboard.press('Escape');
    await expect(drawer).toBeHidden();
    return;
  }
  const touch = await page.context().newCDPSession(page);
  await expect(async () => {
    await animationsSettled(drawer);
    const box = await boxOf(drawer);
    const x = box.x + box.width / 2;
    const y = box.y + 12;
    await touch.send('Input.dispatchTouchEvent', {type: 'touchStart', touchPoints: [{x, y}]});
    for (let step = 1; step <= 12; step++) {
      await touch.send('Input.dispatchTouchEvent', {
        type: 'touchMove',
        touchPoints: [{x, y: y + (step * box.height * 0.6) / 12}],
      });
      await page.evaluate(() => new Promise(requestAnimationFrame));
    }
    await touch.send('Input.dispatchTouchEvent', {type: 'touchEnd', touchPoints: []});
    await expect(drawer).toBeHidden({timeout: 1000});
  }).toPass({intervals: [500]});
}

/** Checks a tappable row fills its list inside the border, so the whole row is the target, with no second control in it. */
export async function expectWholeRowTarget(row: Locator) {
  const fit = await row.evaluate((element: HTMLElement) => {
    const list = element.parentElement!;
    const box = element.getBoundingClientRect();
    return {
      left: Math.round(box.left - list.getBoundingClientRect().left - list.clientLeft),
      width: Math.round(box.width - list.clientWidth),
      height: box.height,
    };
  });
  expect(fit.left).toBe(0);
  expect(fit.width).toBe(0);
  expect(fit.height).toBeGreaterThanOrEqual(64);
  await expect(row.getByRole('button')).toHaveCount(0);
}

/** Checks the 20px decorative icon beside a category's name: centred on it, 8px before it. */
export async function expectCategoryIcon(scope: Locator, name: string) {
  const label = scope.getByText(name, {exact: true});
  const icon = label.locator('xpath=preceding-sibling::*[@aria-hidden="true"][1]');
  await expect(icon.locator('svg')).toBeVisible();
  const [iconBox, labelBox] = await Promise.all([boxOf(icon), boxOf(label)]);
  expect(iconBox).toMatchObject({width: 20, height: 20});
  expect(
    Math.abs(iconBox.y + iconBox.height / 2 - (labelBox.y + labelBox.height / 2)),
  ).toBeLessThanOrEqual(1);
  expect(labelBox.x - (iconBox.x + iconBox.width)).toBe(8);
}

/**
 * Checks that the income source `name` in `scope` has its tile where a category's icon would be: 20px, centred
 * on the name and 8px before it, showing the logo image or, without one, the fallback icon.
 */
export async function expectSourceTile(scope: Locator, name: string, shows: 'logo' | 'icon') {
  const label = scope.getByText(name, {exact: true});
  const tileTest = '@data-testid="merchant-logo-tile"';
  const tile = label.locator(
    `xpath=ancestor-or-self::*[preceding-sibling::*[${tileTest}]][1]/preceding-sibling::*[${tileTest}][1]`,
  );
  if (shows === 'logo') {
    await expect(tile.locator('img')).toBeVisible();
    await expect
      .poll(() => tile.locator('img').evaluate((el: HTMLImageElement) => el.naturalWidth))
      .toBe(1);
  } else {
    await expect(tile.locator('img')).toHaveCount(0);
    await expect(tile.locator('svg')).toBeVisible();
  }
  const [tileBox, labelBox] = await Promise.all([boxOf(tile), boxOf(label)]);
  expect(tileBox).toMatchObject({width: 20, height: 20});
  expect(
    Math.abs(tileBox.y + tileBox.height / 2 - (labelBox.y + labelBox.height / 2)),
  ).toBeLessThanOrEqual(1);
  expect(labelBox.x - (tileBox.x + tileBox.width)).toBe(8);
}

/** Waits until the page no longer scrolls horizontally. */
export async function expectNoHorizontalOverflow(page: Page) {
  await expect
    .poll(() => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth))
    .toBe(true);
}

/** What scrolls in the browser's own scrollbar instead of the app's, the page itself aside. */
export const nativeScrollers = (page: Page) =>
  page.evaluate(() =>
    Array.from(document.querySelectorAll<HTMLElement>('body *'))
      .filter((element) => !element.matches('[data-radix-scroll-area-viewport]'))
      .filter((element) => {
        const style = getComputedStyle(element);
        if (style.scrollbarWidth === 'none') return false;
        const down =
          /auto|scroll/.test(style.overflowY) && element.scrollHeight > element.clientHeight + 1;
        const across =
          /auto|scroll/.test(style.overflowX) && element.scrollWidth > element.clientWidth + 1;
        return down || across;
      })
      .map((element) => element.dataset.testid ?? element.className),
  );

/** Visible amounts that are cut short, run out of their box or break across lines. */
export const brokenAmounts = (page: Page) =>
  page.evaluate(() =>
    Array.from(document.querySelectorAll<HTMLElement>('main .numeric, [role="dialog"] .numeric'))
      .filter((element) => element.offsetParent !== null && element.children.length === 0)
      .filter((element) => !element.closest('svg'))
      .filter((element) => {
        const range = document.createRange();
        range.selectNodeContents(element);
        // Text on more than one line has client rects at more than one height.
        const lines = new Set(
          Array.from(range.getClientRects()).map((rect) => Math.round(rect.bottom)),
        );
        if (lines.size > 1) return true;
        // The text stays inside every box around it, up to the one that scrolls or clips.
        const text = range.getBoundingClientRect();
        for (let box: HTMLElement | null = element; box; box = box.parentElement) {
          const overflow = getComputedStyle(box).overflowX;
          if (overflow === 'auto' || overflow === 'scroll') return false;
          const rect = box.getBoundingClientRect();
          if (text.left < rect.left - 1 || text.right > rect.right + 1) return true;
          if (overflow !== 'visible') return false;
        }
        return false;
      })
      .map((element) => element.textContent),
  );
