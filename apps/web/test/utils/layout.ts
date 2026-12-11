import {Locator, Page, expect} from '@playwright/test';

export async function boxOf(locator: Locator) {
  const box = await locator.boundingBox();
  expect(box).not.toBeNull();
  return box!;
}

/**
 * Where two measurements of the same layout differ by 0.05px or more, as `path: before → after`. WebKit and a drawer's
 * transform put the same box a few hundred-thousandths of a pixel apart, so exact equality fails where nothing moved.
 */
export function layoutShifts(before: unknown, after: unknown): string[] {
  return shifts(before, after, 'value');
}

function shifts(before: unknown, after: unknown, path: string): string[] {
  if (typeof before === 'number' && typeof after === 'number')
    return Math.abs(after - before) < 0.05 ? [] : [`${path}: ${before} → ${after}`];
  if (before && after && typeof before === 'object' && typeof after === 'object') {
    const keys = new Set([...Object.keys(before), ...Object.keys(after)]);
    return [...keys].flatMap((key) =>
      shifts(
        (before as Record<string, unknown>)[key],
        (after as Record<string, unknown>)[key],
        path === 'value' ? key : `${path}.${key}`,
      ),
    );
  }
  return Object.is(before, after) ? [] : [`${path}: ${String(before)} → ${String(after)}`];
}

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

export async function expectLoaded(scope: Page | Locator) {
  if (!('goto' in scope)) {
    await expect(scope).toBeVisible();
    await expect(scope).not.toHaveAttribute('aria-busy', 'true');
  }
  await expect(scope.locator('[aria-busy="true"]')).toHaveCount(0);
}

/**
 * Waits until `scope`, its contents and its ancestors have no finite animation left running (open, fold or slide), so
 * boxes read afterwards come from one settled frame. A container sliding in moves everything inside it. Polls rather
 * than awaiting `finished`, which WebKit rejects when an animation is cancelled; endless ones such as spinners are
 * ignored.
 */
export async function animationsSettled(scope: Locator) {
  await expect
    .poll(() =>
      scope.evaluate((element) => {
        const running = element.getAnimations({subtree: true});
        for (let node = element.parentElement; node; node = node.parentElement)
          running.push(...node.getAnimations());
        return running.filter((animation) => animation.effect?.getTiming().iterations !== Infinity)
          .length;
      }),
    )
    .toBe(0);
}

/**
 * Drags an open phone drawer down by its handle with a finger and lets go, the way a person closes it, then expects it
 * gone. Touches go through Chromium's DevTools protocol, so other browsers close it with Escape instead. The drawer
 * ignores drags for half a second after it opens, so a swipe that comes too early is made again.
 */
export async function swipeDrawerDown(page: Page, drawer: Locator) {
  if (page.context().browser()?.browserType().name() !== 'chromium') {
    // Pressed before the drawer is open, Escape would close whatever lies under it.
    await expect(drawer).toBeVisible();
    await animationsSettled(drawer);
    await page.keyboard.press('Escape');
    await expect(drawer).toBeHidden();
    return;
  }
  await expect(async () => {
    await animationsSettled(drawer);
    const box = await boxOf(drawer);
    await dragFingerDown(page, {x: box.x + box.width / 2, y: box.y + 12}, box.height * 0.6);
    await expect(drawer).toBeHidden({timeout: 1000});
  }).toPass({intervals: [500]});
}

/** Puts a finger down at `from`, moves it `distance` pixels straight down over twelve frames and lifts it. Chromium only. */
export async function dragFingerDown(page: Page, from: {x: number; y: number}, distance: number) {
  const touch = await page.context().newCDPSession(page);
  await touch.send('Input.dispatchTouchEvent', {type: 'touchStart', touchPoints: [from]});
  for (let step = 1; step <= 12; step++) {
    await touch.send('Input.dispatchTouchEvent', {
      type: 'touchMove',
      touchPoints: [{x: from.x, y: from.y + (step * distance) / 12}],
    });
    await page.evaluate(() => new Promise(requestAnimationFrame));
  }
  await touch.send('Input.dispatchTouchEvent', {type: 'touchEnd', touchPoints: []});
  await touch.detach();
}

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

/** Nothing scrolls sideways: neither the window nor the content card. */
export async function expectNoHorizontalOverflow(page: Page) {
  await expect
    .poll(() =>
      page.evaluate(() => {
        const card = document.querySelector('[data-page-scroller]');
        return (
          document.documentElement.scrollWidth <= window.innerWidth &&
          (!card || card.scrollWidth <= card.clientWidth)
        );
      }),
    )
    .toBe(true);
}

/**
 * What scrolls the page: the content card's viewport from `md` (768px) up, where the window never scrolls, or the
 * document on phones.
 */
export function pageScroller(page: Page) {
  return (page.viewportSize()?.width ?? 0) >= 768
    ? page.locator('[data-page-scroller]')
    : page.locator('html');
}

/**
 * Scrolls the page with the wheel over `over`, as its owner would, and waits until the page stops moving: WebKit eases
 * a wheel scroll over several frames and can fire `scrollend` before it settles.
 */
export async function wheelPage(over: Locator, by: number) {
  const page = over.page();
  const box = await boxOf(over);
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.wheel(0, by);
  await pageScroller(page).evaluate(async (element) => {
    const frame = () => new Promise((resolve) => requestAnimationFrame(resolve));
    for (let last = NaN, still = 0; still < 10;) {
      await frame();
      still = element.scrollTop === last ? still + 1 : 0;
      last = element.scrollTop;
    }
  });
}

/** The content card the pages sit in from `md` up: its box, hairline and colour. */
export const contentCard = (page: Page) => page.locator('[data-sidebar="inset"]');

/**
 * An open details panel from `lg` up is a card of its own, 8px from the window's edges and from the content card, which
 * narrows for it, so the card's right edge stays the card's: with a mouse, on a page that scrolls, the card's own
 * scrollbar is what shows and takes the pointer there.
 */
export async function expectPanelBesideCard(page: Page, panel: Locator, what: string) {
  const {width, height} = page.viewportSize()!;
  await expect(panel).toBeVisible();
  await animationsSettled(panel);
  const cardEdge = () =>
    contentCard(page).evaluate((element) => {
      const box = element.getBoundingClientRect();
      const viewport = element.querySelector<HTMLElement>('[data-page-scroller]')!;
      const bar = element.querySelector(':scope > div > [data-orientation="vertical"]');
      const edge = document.elementFromPoint(box.right - 2, box.y + box.height / 2);
      const own =
        matchMedia('(pointer: fine)').matches && viewport.scrollHeight > viewport.clientHeight
          ? bar
          : element;
      return {right: box.right, inCard: !!edge && !!own?.contains(edge)};
    });
  const panelBox = await boxOf(panel);
  expect(
    {y: panelBox.y, height: panelBox.height, right: panelBox.x + panelBox.width},
    what,
  ).toEqual({y: 8, height: height - 16, right: width - 8});
  await expect
    .poll(async () => {
      const [box, edge] = await Promise.all([boxOf(panel), cardEdge()]);
      return {gap: box.x - edge.right, edgeInCard: edge.inCard};
    }, what)
    .toEqual({gap: 8, edgeInCard: true});
}

/**
 * Whether a panel (a sheet, drawer, dialog or details card) is painted the card colour, and the parts inside it that
 * show the page or content colour as a band: painted that colour without a control's boxed edge, as a field or an
 * outline button has. Expect `{fill: 'card', bands: []}`.
 */
const panelSurface = (panel: Locator) =>
  panel.evaluate((element) => {
    const colourOf = (value: string) => {
      const probe = document.createElement('div');
      probe.style.backgroundColor = value;
      element.append(probe);
      const colour = getComputedStyle(probe).backgroundColor;
      probe.remove();
      return colour;
    };
    const card = colourOf('var(--color-card)');
    const pageFills = [colourOf('var(--color-background)'), colourOf('var(--color-content)')];
    const fill = getComputedStyle(element).backgroundColor;
    const bands = [...element.querySelectorAll<HTMLElement>('*')]
      .filter((part) => {
        const style = getComputedStyle(part);
        return (
          part.checkVisibility() &&
          pageFills.includes(style.backgroundColor) &&
          style.borderLeftWidth === '0px'
        );
      })
      .map(
        (part) =>
          part.getAttribute('aria-label') ??
          (part.textContent?.trim().slice(0, 40) || part.tagName.toLowerCase()),
      );
    return {fill: fill === card ? 'card' : fill, bands};
  });

export async function expectOnCard(panel: Locator) {
  await expect.poll(() => panelSurface(panel)).toEqual({fill: 'card', bands: []});
}

/**
 * Playwright runs a page's init scripts in no set order, so each one only seeds an empty storage; a theme stored on a
 * page that has loaded is written straight away, before the reload or navigation that renders it.
 */
export async function storeTheme(page: Page, theme: 'light' | 'dark') {
  await page.addInitScript((value) => {
    if (!localStorage.getItem('vite-ui-theme')) localStorage.setItem('vite-ui-theme', value);
  }, theme);
  if (page.url().startsWith('http'))
    await page.evaluate((value) => localStorage.setItem('vite-ui-theme', value), theme);
}

export const expectTheme = (page: Page, theme: 'light' | 'dark') =>
  expect(page.locator('html')).toHaveClass(new RegExp(`\\b${theme}\\b`));

export const brokenAmounts = (page: Page) =>
  page.evaluate(() =>
    Array.from(document.querySelectorAll<HTMLElement>('main .numeric, [role="dialog"] .numeric'))
      .filter((element) => element.offsetParent !== null && element.children.length === 0)
      .filter((element) => !element.closest('svg'))
      // A field's value scrolls inside it rather than wrapping.
      .filter((element) => !(element instanceof HTMLInputElement))
      .filter((element) => {
        const range = document.createRange();
        range.selectNodeContents(element);
        // Text on more than one line has client rects at more than one height.
        const lines = new Set(
          Array.from(range.getClientRects()).map((rect) => Math.round(rect.bottom)),
        );
        if (lines.size > 1) return true;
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

export function effectiveOpacity(locator: Locator) {
  return locator.evaluate((element) => {
    let opacity = 1;
    for (let node: Element | null = element; node; node = node.parentElement)
      opacity *= Number(getComputedStyle(node).opacity);
    return opacity;
  });
}

/** Whether an element sits fully inside the nearest ancestor that scrolls it. Pass to `locator.evaluate`. */
export function isInScroller(element: Element) {
  let scroller = element.parentElement;
  while (scroller && !['auto', 'scroll'].includes(getComputedStyle(scroller).overflowY))
    scroller = scroller.parentElement;
  const area = (scroller ?? document.documentElement).getBoundingClientRect();
  const box = element.getBoundingClientRect();
  return box.top >= area.top - 1 && box.bottom <= area.bottom + 1;
}

/** Runs `check` with the page's text at 150%, as a browser's large-text setting makes it, then sets it back. */
export async function atLargeText(page: Page, check: () => Promise<void>) {
  await page.addStyleTag({content: 'html { font-size: 150%; }'});
  // Charts size themselves from a ResizeObserver, which reports in the next frame.
  await page.evaluate(
    () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
  );
  await check();
  await page.addStyleTag({content: 'html { font-size: 100%; }'});
}

/**
 * Runs `check` with a 24px default font, as the browser's font-size setting gives it. Unlike `atLargeText`, rem media
 * queries move too, so a rail that needs 64rem closes as it does for someone with that setting. Chromium only, through
 * DevTools.
 */
export async function atLargeDefaultFont(page: Page, check: () => Promise<void>) {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Page.setFontSizes', {fontSizes: {standard: 24}});
  await page.evaluate(
    () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
  );
  await check();
  await cdp.send('Page.setFontSizes', {fontSizes: {standard: 16}});
}

type AuthPageEntrance = {element: string; shownAtOnce: boolean};

/**
 * Records whether each auth page heading (by its text) and form card is at full opacity when it enters the page, before
 * its first frame is painted. Chrome counts an element as the page's largest paint only once it is painted at non-zero opacity.
 */
export async function recordAuthPageEntrances(page: Page) {
  await page.addInitScript(() => {
    const entrances: AuthPageEntrance[] = [];
    Object.assign(window, {authPageEntrances: entrances});
    const record = (element: string, node: Element) =>
      entrances.push({element, shownAtOnce: getComputedStyle(node).opacity === '1'});
    new MutationObserver((mutations) => {
      for (const mutation of mutations)
        for (const node of mutation.addedNodes) {
          if (!(node instanceof Element)) continue;
          const heading = node.id === 'auth-title' ? node : node.querySelector('#auth-title');
          if (heading) record(heading.textContent ?? '', heading);
          const card = node.matches('[data-testid="auth-content"]')
            ? node
            : node.querySelector('[data-testid="auth-content"]');
          if (card) record('form card', card);
        }
    }).observe(document, {childList: true, subtree: true});
  });
  return () =>
    page.evaluate(
      () => (window as unknown as {authPageEntrances: AuthPageEntrance[]}).authPageEntrances,
    );
}

/** Whether a box is drawn as a circle: as wide as tall, with corners rounded by at least half its side. */
export const isRound = (locator: Locator) =>
  locator.evaluate((element) => {
    const {width, height} = element.getBoundingClientRect();
    return (
      width === height && parseFloat(getComputedStyle(element).borderTopLeftRadius) >= width / 2
    );
  });

/** Wheels the details' scroller, as a person would, until the element is wholly in view. */
export async function wheelIntoView(page: Page, locator: Locator) {
  const inView = () =>
    locator.evaluate((element) => {
      const box = element.getBoundingClientRect();
      const area = element.closest('[data-radix-scroll-area-viewport]')!.getBoundingClientRect();
      return box.top >= area.top - 1 && box.bottom <= area.bottom + 1;
    });
  await expect(async () => {
    if (!(await inView())) {
      const area = await locator.evaluate((element) => {
        const box = element.closest('[data-radix-scroll-area-viewport]')!.getBoundingClientRect();
        const target = element.getBoundingClientRect();
        return {
          x: box.x + box.width / 2,
          y: box.y + box.height / 2,
          by:
            target.bottom > box.bottom + 1
              ? target.bottom - box.bottom + 8
              : target.top - box.top - 8,
        };
      });
      // WebKit eases a wheel scroll over several frames, so boxes read before it ends move afterwards.
      const scrolled = await locator.evaluateHandle((element) => ({
        ended: new Promise((resolve) => {
          element
            .closest('[data-radix-scroll-area-viewport]')!
            .addEventListener('scrollend', resolve, {once: true});
          setTimeout(resolve, 2000);
        }),
      }));
      await page.mouse.move(area.x, area.y);
      await page.mouse.wheel(0, area.by);
      await scrolled.evaluate(({ended}) => ended);
    }
    expect(await inView()).toBe(true);
  }).toPass();
}
