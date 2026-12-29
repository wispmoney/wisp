import {Locator, Page, expect} from '@playwright/test';
import {mkdir} from 'node:fs/promises';
import {join} from 'node:path';

const pageStandsStill = (page: Page) =>
  expect
    .poll(() =>
      page
        .locator('[data-page-movement]')
        .evaluateAll((pages) => pages.flatMap((shown) => shown.getAnimations()).length),
    )
    .toBe(0);

export async function boxOf(locator: Locator) {
  await pageStandsStill(locator.page());
  const box = await locator.boundingBox();
  expect(box).not.toBeNull();
  return box!;
}

export async function watchPlaces(frame: Locator, items: Locator) {
  const seen = await frame.evaluateHandle(
    (root, all) => {
      const places = new Set<string>();
      const look = () => {
        if (!all.every((one) => one.isConnected)) return;
        const boxes = [root, ...(all as Element[])].map((one) => one.getBoundingClientRect());
        places.add(boxes.map(({y, height}) => `${y.toFixed(1)}+${height.toFixed(1)}`).join(' '));
        requestAnimationFrame(look);
      };
      look();
      return places;
    },
    await items.elementHandles(),
  );
  return () => seen.evaluate((places) => [...places]);
}

export async function watchRows(list: Locator) {
  const seen = await list.evaluateHandle((root) => {
    const lengths = new Set<string>();
    const look = () => {
      if (!root.isConnected) return void lengths.add('gone');
      lengths.add(`${root.querySelectorAll('li').length} at ${root.getBoundingClientRect().y}`);
      requestAnimationFrame(look);
    };
    look();
    return lengths;
  });
  return () => seen.evaluate((lengths) => [...lengths]);
}

export const roomAroundLetters = (mark: Locator) =>
  mark.evaluate((element) => {
    const range = document.createRange();
    range.selectNodeContents(element);
    const style = getComputedStyle(element);
    const canvas = document.createElement('canvas').getContext('2d')!;
    canvas.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
    const letters = canvas.measureText(element.textContent ?? '');
    const width = range.getBoundingClientRect().width;
    return (
      element.getBoundingClientRect().width / 2 -
      Math.hypot(width / 2, letters.actualBoundingBoxAscent / 2)
    );
  });

export const cellStarts = (row: Locator) =>
  row.evaluate((line) =>
    [...line.children]
      .map((cell) => cell.getBoundingClientRect())
      .filter(({width}) => width > 0)
      .slice(0, -1)
      .map(({x}) => x),
  );

export async function gapBetween(above: Locator, below: Locator) {
  const [upper, lower] = await Promise.all([above, below].map(boxOf));
  return lower.y - upper.y - upper.height;
}

export const brokenWords = (button: Locator) =>
  button.evaluate((element) => {
    const texts = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
    const broken: string[] = [];
    while (texts.nextNode())
      for (const word of texts.currentNode.textContent!.matchAll(/\S+/g)) {
        const letters = document.createRange();
        letters.setStart(texts.currentNode, word.index);
        letters.setEnd(texts.currentNode, word.index + word[0].length);
        if (letters.getClientRects().length > 1) broken.push(word[0]);
      }
    return broken;
  });

export const wordsUnder = (control: Locator, {within = 0} = {}) =>
  control.evaluate((self, within) => {
    const box = self.getBoundingClientRect();
    const middle = (box.top + box.bottom) / 2;
    const texts = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    const under: string[] = [];
    for (let text = texts.nextNode(); text; text = texts.nextNode()) {
      const {parentElement: owner, textContent: words} = text;
      if (self.contains(text) || !words!.trim()) continue;
      if (!owner!.checkVisibility({visibilityProperty: true})) continue;
      const range = document.createRange();
      range.selectNodeContents(text);
      const isUnder = [...range.getClientRects()].some(
        ({left, right, top, bottom}) =>
          top < middle + within / 2 &&
          middle - within / 2 < bottom &&
          left < box.right - 0.5 &&
          right > box.left + 0.5,
      );
      if (isUnder) under.push(words!);
    }
    return under;
  }, within);

export const textFits = (element: Locator) =>
  element.evaluate((node) => node.scrollWidth <= node.clientWidth);

/**
 * WebKit: with a drawer's transform, puts the same box a few hundred-thousandths of a pixel apart, so exact equality
 * fails where nothing moved.
 */
export function layoutShifts(before: unknown, after: unknown): string[] {
  return isMeasured(before) ? shifts(before, after, 'value') : ['nothing was measured'];
}

const isMeasured = (value: unknown): boolean =>
  typeof value === 'object' && value !== null
    ? Object.values(value).some(isMeasured)
    : value !== null && value !== undefined;

// Playwright: Locator.all() answers an empty list at once instead of waiting for an element.
export async function allOf(parts: Locator) {
  await expect(parts).not.toHaveCount(0);
  return parts.all();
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

export async function expectOnLineOf(heading: Locator, control: Locator) {
  const [title, action] = [await boxOf(heading), await boxOf(control)];
  expect(action.y + action.height / 2).toBeCloseTo(title.y + title.height / 2, 0);
  expect(action.x).toBeGreaterThanOrEqual(title.x + title.width);
}

export async function expectLoaded(scope: Page | Locator) {
  if (!('goto' in scope)) {
    await expect(scope).toBeVisible();
    await expect(scope).not.toHaveAttribute('aria-busy', 'true');
  }
  await expect(scope.locator('[aria-busy="true"]')).toHaveCount(0);
}

/** WebKit: blends the next pixels into a picture that starts or ends between two device pixels. */
export async function bandAcross(bar: Locator, past = 12) {
  const {x, y, width, height} = await boxOf(bar);
  const scale = await bar.evaluate(() => devicePixelRatio);
  const wholePixel = (at: number) => Math.floor(at * scale) / scale;
  const [left, top] = [wholePixel(Math.max(0, x - past)), wholePixel(y)];
  const [right, bottom] = [wholePixel(x + width + past), wholePixel(y + height)];
  return bar
    .page()
    .screenshot({clip: {x: left, y: top, width: right - left, height: bottom - top}});
}

export async function pastTheCover(inside: Locator, rows: Locator) {
  const cover = await inside.evaluate((element) => {
    let pinned: Element | null = element;
    while (pinned && getComputedStyle(pinned).position !== 'sticky') pinned = pinned.parentElement;
    if (!pinned) throw new Error('Nothing around this is pinned');
    const {boxShadow} = getComputedStyle(pinned);
    const past = Array.from(boxShadow.matchAll(/(-?[\d.]+)px 0px 0px 0px/g), ([, x]) => Number(x));
    if (new Set(past.map(Math.abs)).size !== 1)
      throw new Error(`The pinned part has no cover beside it: ${boxShadow}`);
    const box = pinned.getBoundingClientRect();
    return {left: box.left + Math.min(...past), right: box.right + Math.max(...past)};
  });
  await expect(rows).not.toHaveCount(0);
  return rows.evaluateAll(
    (all, {left, right}) =>
      all.flatMap((row) => {
        const box = row.getBoundingClientRect();
        const fill = getComputedStyle(row, '::before');
        const past = (side: string) =>
          fill.position === 'absolute' ? Math.min(0, parseFloat(side) || 0) : 0;
        const beside = [left - box.left - past(fill.left), box.right - past(fill.right) - right];
        return Math.max(...beside) > 0.5 ? [{row: row.textContent, beside}] : [];
      }),
    cover,
  );
}

export const isUncovered = (part: Locator) =>
  part.evaluate((element) => {
    const {x, y, width, height} = element.getBoundingClientRect();
    return element.contains(document.elementFromPoint(x + width / 2, y + height / 2));
  });

/** WebKit: scrolls to what took focus some frames later. */
export const outOfReach = (controls: Locator) =>
  controls.evaluateAll(async (all) => {
    const inReach = (control: Element) => {
      const {x, y, width, height} = control.getBoundingClientRect();
      return control.contains(document.elementFromPoint(x + width / 2, y + height / 2));
    };
    const missed: (string | null)[] = [];
    for (const control of all) {
      (control as HTMLElement).focus();
      for (let frames = 0; frames < 2 || (frames < 30 && !inReach(control)); frames += 1)
        await new Promise(requestAnimationFrame);
      if (!inReach(control)) missed.push(control.ariaLabel ?? control.textContent);
    }
    return missed;
  });

/** WebKit: rejects `finished` when an animation is cancelled. Base UI: marks an entry that has not started yet. */
export async function scrolledToEnd(inside: Locator) {
  await expect
    .poll(() =>
      inside.evaluate((el) => {
        const scrolls = (box: Element) =>
          /auto|scroll/.test(getComputedStyle(box).overflowY) &&
          box.scrollHeight > box.clientHeight + 1;
        let scroller = el.parentElement;
        while (scroller && !scrolls(scroller)) scroller = scroller.parentElement;
        return scroller
          ? scroller.scrollHeight - scroller.clientHeight - scroller.scrollTop
          : Infinity;
      }),
    )
    .toBeLessThan(1);
}

export async function animationsSettled(scope: Locator) {
  await expect
    .poll(() =>
      scope.evaluate((element) => {
        const about = '[data-starting-style]';
        if (element.closest(about) || element.querySelector(about)) return 'about to start';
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
 * Playwright: only Chromium's DevTools protocol can send touches. Vaul ignores drags for half a second after a drawer
 * opens.
 */
export async function swipeDrawerDown(page: Page, drawer: Locator) {
  if (page.context().browser()?.browserType().name() !== 'chromium') {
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

export async function dragFingerDown(page: Page, from: {x: number; y: number}, distance: number) {
  const finger = await fingerOn(page);
  await finger.down(from);
  await finger.moveTo({y: from.y + distance}, 12);
  await finger.lift();
}

type FingerAt = {x: number; y: number};

/** Playwright: only Chromium's DevTools protocol can send touches. */
export async function fingerOn(page: Page) {
  const touch = await page.context().newCDPSession(page);
  const send = async (type: 'touchStart' | 'touchMove' | 'touchEnd', touchPoints: FingerAt[]) => {
    await touch.send('Input.dispatchTouchEvent', {type, touchPoints});
  };
  let at: FingerAt = {x: 0, y: 0};
  const move = async (to: FingerAt) => {
    at = to;
    await send('touchMove', [at]);
    await page.evaluate(() => new Promise(requestAnimationFrame));
  };
  return {
    async down(point: FingerAt) {
      at = point;
      await send('touchStart', [at]);
    },
    async tremble() {
      const {x, y} = at;
      await move({x: x + 2, y});
      await move({x, y});
    },
    async moveTo(to: Partial<FingerAt>, steps = 5) {
      const from = at;
      const end = {...from, ...to};
      for (let step = 1; step <= steps; step++)
        await move({
          x: from.x + ((end.x - from.x) * step) / steps,
          y: from.y + ((end.y - from.y) * step) / steps,
        });
    },
    secondDown: (point: FingerAt) => send('touchStart', [at, point]),
    async lift() {
      await send('touchEnd', []);
    },
    /** Playwright: tap() first scrolls a part that a pinned bar half covers, which a finger does not. */
    async pressLowerEdge(part: Locator) {
      const {x, y, width, height} = await boxOf(part);
      await send('touchStart', [{x: x + width / 2, y: y + height - 8}]);
      await send('touchEnd', []);
    },
  };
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

export function pageScroller(page: Page) {
  return page.locator('[data-page-scroller]');
}

export const UNDER_THE_LID = 1;

export const contentBox = (page: Page) =>
  pageScroller(page).evaluate((card) => {
    const top = card.getBoundingClientRect().top + card.clientTop;
    return {top, bottom: top + card.clientHeight};
  });

/** WebKit: eases a wheel scroll over several frames and can fire `scrollend` before it settles. */
const staysStill = (locator: Locator, by: 'scrollTop' | 'place') =>
  locator.evaluate(async (element, by) => {
    const read = () => (by === 'place' ? element.getBoundingClientRect().top : element.scrollTop);
    const frame = () => new Promise((resolve) => requestAnimationFrame(resolve));
    for (let last = NaN, still = 0; still < 10;) {
      await frame();
      still = read() === last ? still + 1 : 0;
      last = read();
    }
  }, by);

export const scrollSettled = (scroller: Locator) => staysStill(scroller, 'scrollTop');
export const placeSettled = (locator: Locator) => staysStill(locator, 'place');

export const pageScrollSettled = (page: Page) => scrollSettled(pageScroller(page));

export async function wheelPage(over: Locator, by: number) {
  const page = over.page();
  const box = await boxOf(over);
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.wheel(0, by);
  await pageScrollSettled(page);
}

export const pageColumn = (page: Page) => page.locator('main');

export async function expectPanelBesidePage(page: Page, panel: Locator, what: string) {
  const {width, height} = page.viewportSize()!;
  await expect(panel).toBeVisible();
  await animationsSettled(panel);
  const top = await boxOf(page.getByRole('banner'));
  const columnEdge = () =>
    pageColumn(page).evaluate((element) => {
      const box = element.getBoundingClientRect();
      const viewport = element.querySelector<HTMLElement>('[data-page-scroller]')!;
      const bar = element.querySelector(':scope > div > [data-orientation="vertical"]');
      const edge = document.elementFromPoint(box.right - 2, box.y + box.height / 2);
      const own =
        matchMedia('(pointer: fine)').matches && viewport.scrollHeight > viewport.clientHeight
          ? bar
          : element;
      return {right: box.right, inColumn: !!edge && !!own?.contains(edge)};
    });
  const panelBox = await boxOf(panel);
  const below = top.y + top.height + 8;
  expect(
    {y: panelBox.y, height: panelBox.height, right: panelBox.x + panelBox.width},
    what,
  ).toEqual({y: below, height: height - below - 8, right: width - 8});
  await expect
    .poll(async () => {
      const [box, edge] = await Promise.all([boxOf(panel), columnEdge()]);
      return {gap: box.x - edge.right, edgeInColumn: edge.inColumn};
    }, what)
    .toEqual({gap: 8, edgeInColumn: true});
}

export async function expectOnPaper(panel: Locator) {
  await expect
    .poll(() =>
      panel.evaluate((element) => {
        const probe = document.createElement('div');
        probe.style.backgroundColor = 'var(--color-paper)';
        element.append(probe);
        const paper = getComputedStyle(probe).backgroundColor;
        probe.remove();
        return getComputedStyle(element).backgroundColor === paper;
      }),
    )
    .toBe(true);
}

/** Playwright: runs a page's init scripts in no set order. */
export async function storeTheme(page: Page, theme: 'light' | 'dark') {
  await page.addInitScript((value) => {
    if (!localStorage.getItem('vite-ui-theme')) localStorage.setItem('vite-ui-theme', value);
  }, theme);
  if (page.url().startsWith('http'))
    await page.evaluate((value) => localStorage.setItem('vite-ui-theme', value), theme);
}

export const expectTheme = (page: Page, theme: 'light' | 'dark') =>
  expect(page.locator('html')).toHaveClass(new RegExp(`\\b${theme}\\b`));

export const brokenAmounts = (scope: Page | Locator) =>
  ('mainFrame' in scope ? scope.locator('body') : scope).evaluate(
    (root, wholePage) =>
      (wholePage ? [...root.querySelectorAll('main, [role="dialog"]')] : [root])
        .flatMap((part) => [
          ...part.querySelectorAll('.numeric, .figure'),
          ...[...part.querySelectorAll('.tabular-nums, .tabular-nums *')].filter(
            (element) =>
              element.children.length === 0 && /^\d[\d.,]*$/.test(element.textContent.trim()),
          ),
        ])
        .filter((element) => element instanceof HTMLElement)
        .filter(
          (element) =>
            element.offsetParent !== null &&
            (element.children.length === 0 || element.matches('span.figure')),
        )
        .filter((element) => !element.closest('svg'))
        // Browsers: a field's value scrolls inside it rather than wrapping.
        .filter((element) => !(element instanceof HTMLInputElement))
        .filter((element) => {
          if (!element.closest('[data-sign]')) return true;
          const text = element.getBoundingClientRect();
          for (let box = element.parentElement; box && box !== root; box = box.parentElement) {
            if (!box.matches('.overflow-hidden')) continue;
            const line = box.getBoundingClientRect();
            if (text.top >= line.bottom - 1 || text.bottom <= line.top + 1) return false;
          }
          return true;
        })
        .filter((element) => {
          const range = document.createRange();
          range.selectNodeContents(element);
          // Browsers: text on more than one line has client rects one below the other.
          const parts = Array.from(range.getClientRects()).filter((rect) => rect.width > 0);
          const lowest = Math.max(...parts.map((rect) => rect.top));
          if (parts.some((rect) => rect.bottom <= lowest + 1)) return true;
          const text = range.getBoundingClientRect();
          const outside = wholePage ? null : root.parentElement;
          for (let box: HTMLElement | null = element; box !== outside; box = box.parentElement) {
            if (!box) return false;
            const {overflowX: overflow, display} = getComputedStyle(box);
            if (display === 'contents') continue;
            if (overflow === 'auto' || overflow === 'scroll') return false;
            const rect = box.getBoundingClientRect();
            if (text.left < rect.left - 1 || text.right > rect.right + 1) return true;
            if (overflow !== 'visible') return false;
          }
          return false;
        })
        .map((element) => element.textContent),
    'mainFrame' in scope,
  );

export const stateLines = (stateLine: Locator) =>
  stateLine.evaluate((element) => {
    const clip = element.getBoundingClientRect();
    const lines = new Map<number, {text: string; left: number; right: number; middle: number}>();
    const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const range = document.createRange();
      range.selectNodeContents(node);
      for (const {left, right, top, bottom} of range.getClientRects()) {
        const isClipped = right <= clip.left + 1 || left >= clip.right - 1;
        if (isClipped) continue;
        const line = Math.round(top);
        const before = lines.get(line) ?? {text: '', left, right, middle: (top + bottom) / 2};
        lines.set(line, {
          text: before.text + node.textContent,
          left: Math.min(before.left, left),
          right: Math.max(before.right, right),
          middle: before.middle,
        });
      }
    }
    return [...lines.values()];
  });

export const unevenWords = (line: Locator) =>
  line.evaluate((sentence) => {
    const texts = document.createTreeWalker(sentence, NodeFilter.SHOW_TEXT);
    const nodes: Text[] = [];
    while (texts.nextNode())
      if (texts.currentNode.textContent?.trim()) nodes.push(texts.currentNode as Text);
    const range = document.createRange();
    const pieces = nodes.map((node) => {
      range.selectNodeContents(node);
      const rects = [...range.getClientRects()];
      const [first, last] = [rects[0], rects[rects.length - 1]];
      const mark = document.createElement('i');
      mark.style.cssText = 'display:inline-block;width:0;height:0';
      node.before(mark);
      const baseline = mark.getBoundingClientRect().bottom;
      mark.remove();
      return {
        words: node.data.trim(),
        size: parseFloat(getComputedStyle(node.parentElement!).fontSize),
        left: first.left,
        right: last.right,
        baseline,
        lastBaseline: baseline + last.bottom - first.bottom,
      };
    });
    return pieces
      .filter(({size, left, baseline}, at) => {
        const before = pieces[Math.max(0, at - 1)];
        const startsLine = at === 0 || left < before.right - 1;
        const isOff = !startsLine && Math.abs(baseline - before.lastBaseline) > 0.6;
        return isOff || Math.abs(size - pieces[0].size) > 0.6;
      })
      .map(({words, size, baseline}) => `${words}: ${size}px at ${Math.round(baseline * 10) / 10}`);
  });

export const lineCount = (text: Locator) =>
  text.evaluate((element) => {
    const range = document.createRange();
    range.selectNodeContents(element);
    return new Set([...range.getClientRects()].map(({top}) => Math.round(top))).size;
  });

export const visibleText = (locator: Locator) =>
  locator.evaluate((element: HTMLElement) => element.innerText.replace(/\s+/g, ' ').trim());

export function effectiveOpacity(locator: Locator) {
  return locator.evaluate((element) => {
    let opacity = 1;
    for (let node: Element | null = element; node; node = node.parentElement)
      opacity *= Number(getComputedStyle(node).opacity);
    return opacity;
  });
}

export const scrollPlace = (locator: Locator) =>
  locator.evaluate((element) => {
    let scroller = element.parentElement;
    while (scroller && !['auto', 'scroll'].includes(getComputedStyle(scroller).overflowY))
      scroller = scroller.parentElement;
    const view = scroller ?? document.documentElement;
    const {scrollTop, scrollWidth, clientWidth} = view;
    const area = view.getBoundingClientRect();
    const box = element.getBoundingClientRect();
    return {
      inView: box.top >= area.top - 1 && box.bottom <= area.bottom + 1,
      scrolled: scrollTop,
      contentTop: area.top + parseFloat(getComputedStyle(view).paddingTop),
      sideways: scrollWidth - clientWidth,
    };
  });

export const isInScroller = async (locator: Locator) => (await scrollPlace(locator)).inView;

async function drawAtTextSize(page: Page, percent: number) {
  await page.addStyleTag({content: `html { font-size: ${percent}%; }`});
  // Browsers: a ResizeObserver reports in the next frame.
  await page.evaluate(
    () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
  );
}

export async function atTextSize(page: Page, percent: number, check: () => Promise<void>) {
  await drawAtTextSize(page, percent);
  await check();
  await drawAtTextSize(page, 100);
}

export const atLargeText = (page: Page, check: () => Promise<void>) => atTextSize(page, 150, check);

export const atDoubleText = (page: Page, check: () => Promise<void>) =>
  atTextSize(page, 200, check);

export const atUsualText = (_page: Page, check: () => Promise<void>) => check();

/** Chromium: sets the default font size only through DevTools. */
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

/** Chrome: counts an element as the page's largest paint only once it is painted at non-zero opacity. */
export async function recordAuthPageEntrances(page: Page) {
  await page.addInitScript(() => {
    const entrances: AuthPageEntrance[] = [];
    Object.assign(window, {authPageEntrances: entrances});
    const isShown = (node: Element | null): boolean =>
      !node || (getComputedStyle(node).opacity === '1' && isShown(node.parentElement));
    const record = (element: string, node: Element) =>
      entrances.push({element, shownAtOnce: isShown(node)});
    new MutationObserver((mutations) => {
      for (const mutation of mutations)
        for (const node of mutation.addedNodes) {
          if (!(node instanceof Element) || node.closest('#opening')) continue;
          const heading = node.matches('h1') ? node : node.querySelector('h1');
          if (heading) record(heading.textContent ?? '', heading);
          const form = node.matches('.step-body') ? node : node.querySelector('.step-body');
          if (form) record('form', form);
        }
    }).observe(document, {childList: true, subtree: true});
  });
  return () =>
    page.evaluate(
      () => (window as unknown as {authPageEntrances: AuthPageEntrance[]}).authPageEntrances,
    );
}

export const isRound = (locator: Locator) =>
  locator.evaluate((element) => {
    const {width, height} = element.getBoundingClientRect();
    return (
      width === height && parseFloat(getComputedStyle(element).borderTopLeftRadius) >= width / 2
    );
  });

const SCROLLER = [
  '[data-fills-page] [role="group"]',
  '[data-popup-body] [role="group"]',
  '[data-popup-body]',
  '[data-radix-scroll-area-viewport]',
  '[data-page-scroller]',
].join(', ');

export async function wheelIntoView(page: Page, locator: Locator) {
  const inView = () =>
    locator.evaluate((element, scroller) => {
      const box = element.getBoundingClientRect();
      const area = element.closest(scroller)!.getBoundingClientRect();
      return box.top >= area.top - 1 && box.bottom <= area.bottom + 1;
    }, SCROLLER);
  await expect(async () => {
    if (!(await inView())) {
      const area = await locator.evaluate((element, scroller) => {
        const box = element.closest(scroller)!.getBoundingClientRect();
        const target = element.getBoundingClientRect();
        return {
          x: box.x + box.width / 2,
          y: box.y + box.height / 2,
          by:
            target.bottom > box.bottom + 1
              ? target.bottom - box.bottom + 8
              : target.top - box.top - 8,
        };
      }, SCROLLER);
      // WebKit: eases a wheel scroll over several frames, so boxes read before it ends move afterwards.
      const scrolled = await locator.evaluateHandle(
        (element, scroller) => ({
          ended: new Promise((resolve) => {
            element.closest(scroller)!.addEventListener('scrollend', resolve, {once: true});
            setTimeout(resolve, 2000);
          }),
        }),
        SCROLLER,
      );
      await page.mouse.move(area.x, area.y);
      await page.mouse.wheel(0, area.by);
      await scrolled.evaluate(({ended}) => ended);
    }
    expect(await inView()).toBe(true);
  }).toPass();
}

export const searchLine = (input: Locator) =>
  input.evaluate((element) => {
    const field = getComputedStyle(element);
    const row = getComputedStyle(element.parentElement!);
    return {
      height: field.height,
      fill: field.backgroundColor,
      border: field.borderTopWidth,
      outline: field.outlineStyle,
      hairline: row.borderBottomWidth,
      inset: row.paddingLeft,
      spansPanel:
        element.parentElement!.getBoundingClientRect().width ===
        element.parentElement!.parentElement!.clientWidth,
    };
  });
export const SEARCH_LINE = {
  height: '44px',
  fill: 'rgba(0, 0, 0, 0)',
  border: '0px',
  outline: 'none',
  hairline: '1px',
  inset: '12px',
  spansPanel: true,
};

export const smallTargets = (scope: Locator) =>
  scope.evaluate((root) => {
    const targets = Array.from(root.querySelectorAll<HTMLElement>('a, button')).filter((element) =>
      element.checkVisibility({visibilityProperty: true}),
    );
    if (targets.length === 0) return ['no link or button was measured'];
    return targets
      .filter((element) => {
        const box = element.getBoundingClientRect();
        const after = getComputedStyle(element, '::after');
        const around = after.content !== 'none' && after.position === 'absolute';
        const size = (own: number, added: string) =>
          Math.max(own, around ? parseFloat(added) || 0 : 0);
        return size(box.height, after.height) < 43.5 || size(box.width, after.width) < 43.5;
      })
      .map((element) => element.getAttribute('aria-label') ?? element.textContent?.trim());
  });

export const marksInTheWay = (navigation: Locator) =>
  navigation.getByRole('link').evaluateAll((links) =>
    links.slice(1).flatMap((next, before) => {
      const link = links[before];
      const mark = link.querySelector('[data-nav-mark]');
      if (!mark) return [];
      const outline = parseFloat(getComputedStyle(next, '::after').left);
      const {right} = mark.getBoundingClientRect();
      return right < next.getBoundingClientRect().left + outline ? [] : [link.textContent];
    }),
  );

export const outside = (root: Locator, selector: string) =>
  root.evaluate((element, inner) => {
    const box = element.getBoundingClientRect();
    const parts = Array.from(element.querySelectorAll<HTMLElement>(inner)).filter(
      (child) => child.getClientRects().length > 0,
    );
    if (parts.length === 0) return [`nothing was measured for ${inner}`];
    return parts
      .filter((child) => {
        const rect = child.getBoundingClientRect();
        return rect.left < box.left - 0.5 || rect.right > box.right + 0.5;
      })
      .map((child) => child.getAttribute('aria-label') ?? child.textContent?.trim());
  }, selector);

export async function capturePolish(target: Page | Locator, file: string, fullPage = false) {
  if (!process.env.HOME_POLISH_CAPTURE_DIR) return;
  await mkdir(process.env.HOME_POLISH_CAPTURE_DIR, {recursive: true});
  const path = join(process.env.HOME_POLISH_CAPTURE_DIR, file);
  await ('goto' in target ? target.screenshot({path, fullPage}) : target.screenshot({path}));
}

export async function expectPhoneTargets(page: Page, width: number) {
  if (width < 640) expect.soft(await smallTargets(page.getByRole('main'))).toEqual([]);
}

async function swipe(page: Page, x: number, from: number, to: number) {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setTouchEmulationEnabled', {enabled: true});
  await cdp.send('Input.dispatchTouchEvent', {type: 'touchStart', touchPoints: [{x, y: from}]});
  for (let move = 1; move <= 10; move++) {
    await cdp.send('Input.dispatchTouchEvent', {
      type: 'touchMove',
      touchPoints: [{x, y: from + ((to - from) * move) / 10}],
    });
    await page.evaluate(() => new Promise(requestAnimationFrame));
  }
  await cdp.send('Input.dispatchTouchEvent', {type: 'touchEnd', touchPoints: []});
  await cdp.send('Emulation.setTouchEmulationEnabled', {enabled: false});
}

type Area = {x: number; y: number; width: number; height: number};

export async function wheelDown(page: Page, area: Area) {
  await page.mouse.move(area.x + area.width / 2, area.y + area.height / 2);
  await page.mouse.wheel(0, 4000);
}

export async function scrollUnderFinger(page: Page, area: Area, browserName: string) {
  // Playwright: only Chromium's DevTools protocol can send touches.
  if (browserName !== 'chromium') return wheelDown(page, area);
  await swipe(page, area.x + area.width / 2, area.y + area.height - 20, area.y + 20);
}

export async function expectOwnFonts(scope: Locator) {
  const borrowed = await scope.evaluate((root) =>
    [root, ...root.querySelectorAll('*')]
      .filter((element) => element.getClientRects().length > 0)
      .filter((element) =>
        [...element.childNodes].some((node) => node.nodeType === 3 && node.textContent?.trim()),
      )
      .filter(
        (element) =>
          !/^(ui-monospace|"?(Geist|Newsreader) )/.test(getComputedStyle(element).fontFamily),
      )
      .map((element) => `${element.tagName} ${element.textContent?.trim().slice(0, 40)}`),
  );
  expect(borrowed, 'text in a font its part does not set').toEqual([]);
}

export async function expectPressableAcross44px(scope: Locator) {
  const missed = await scope.locator('button, input, a').evaluateAll((controls) =>
    controls.flatMap((control) => {
      control.scrollIntoView({block: 'center', behavior: 'instant'});
      const box = control.getBoundingClientRect();
      const middle = {x: box.left + box.width / 2, y: box.top + box.height / 2};
      if (!control.contains(document.elementFromPoint(middle.x, middle.y))) return [];
      const footer = control.closest('[data-layer]')?.querySelector('footer');
      const isCut = box.bottom > (footer?.getBoundingClientRect().top ?? Infinity);
      if (isCut && !footer!.contains(control)) return [];
      const search = control.closest('[data-search-list]')?.querySelector('[data-field]');
      const isCutBySearch = box.top < (search?.parentElement!.getBoundingClientRect().bottom ?? 0);
      if (isCutBySearch && !search!.contains(control)) return [];
      const edges = [
        [middle.x - 21, middle.y],
        [middle.x + 21, middle.y],
        [middle.x, middle.y - 21],
        [middle.x, middle.y + 21],
      ];
      return edges.some(([x, y]) => !control.contains(document.elementFromPoint(x, y)))
        ? [control.getAttribute('aria-label') ?? control.textContent?.trim()]
        : [];
    }),
  );
  expect(missed, 'controls that miss a press within 44 px').toEqual([]);
}

export const pressableHeight = (control: Locator) =>
  control.evaluate((element) => {
    element.scrollIntoView({block: 'center', behavior: 'instant'});
    const {left, right, top, bottom} = element.getBoundingClientRect();
    const [x, middle] = [(left + right) / 2, (top + bottom) / 2];
    const takes = (y: number) => element.contains(document.elementFromPoint(x, y));
    let height = 0;
    for (let y = middle; takes(y); y--) height++;
    for (let y = middle + 1; takes(y); y++) height++;
    return height;
  });

export const firstWordTop = (part: Locator) =>
  part.evaluate((element) => {
    const words = document.createRange();
    words.selectNodeContents(
      document
        .createTreeWalker(element, NodeFilter.SHOW_TEXT, (text) =>
          text.textContent?.trim() ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_SKIP,
        )
        .nextNode()!,
    );
    return words.getBoundingClientRect().top;
  });

export async function setTextSize(page: Page, text: string) {
  await page.addInitScript((size) => {
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(`html { font-size: ${size}; }`);
    document.adoptedStyleSheets.push(sheet);
  }, text);
  await page.evaluate((size) => {
    document.documentElement.style.fontSize = size;
  }, text);
}

/** Android: has no Georgia and draws Noto Serif, which is this much wider than Liberation Serif. */
export const useAndroidSerif = (page: Page) =>
  page.addInitScript(() => {
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(
      "@font-face { font-family: Georgia; src: local('Liberation Serif'); size-adjust: 124%; }",
    );
    document.adoptedStyleSheets.push(sheet);
  });

export const HOME_INDICATOR = 34;

export async function setBottomInset(page: Page, bottom: number) {
  const session = await page.context().newCDPSession(page);
  await session.send('Emulation.setSafeAreaInsetsOverride', {insets: {bottom}});
}

export async function expectTextInside(part: Locator) {
  const past = await part.evaluate((element) => {
    const {right} = element.getBoundingClientRect();
    const words = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
    const past = [0];
    while (words.nextNode()) {
      if (words.currentNode.parentElement?.closest('.sr-only')) continue;
      const text = document.createRange();
      text.selectNodeContents(words.currentNode);
      past.push(...[...text.getClientRects()].map((box) => box.right - right));
    }
    return Math.max(...past);
  });
  expect(past).toBeLessThanOrEqual(0.5);
}

/** Playwright: has no on-screen keyboard, so this gives the page the lower view one leaves. */
export async function openPhoneKeyboard(page: Page, heightAbove: number) {
  await page.evaluate((height) => {
    Object.defineProperty(VisualViewport.prototype, 'height', {
      configurable: true,
      get: () => height,
    });
    window.visualViewport!.dispatchEvent(new Event('resize'));
  }, heightAbove);
}
