import {type Browser, type Page, expect, test} from '@playwright/test';

import {expectAccessible} from '../utils/accessibility';
import {CATALOGUE_SECTIONS, openCatalogue, sectionsBy} from '../utils/catalogue';
import {
  animationsSettled,
  atLargeText,
  atTextSize,
  atUsualText,
  boxOf,
  expectOwnFonts,
  roomAroundLetters,
} from '../utils/layout';
import {toasts} from '../utils/toasts';
import {COMPONENT_SECTIONS} from './component-sections';
import {
  COLOURS,
  COMPONENTS,
  type Expectation,
  type Measured,
  NARROW_ROW,
  type Painted,
  RING_TRACES_FILL,
  ROW_FILL,
  TEXT_STYLES,
} from './expected';

test.use({reducedMotion: 'reduce'});

const WIDTHS = {phone: 390, wide: 1280} as const;
const THEMES = ['light', 'dark'] as const;
const RING_SECTIONS = ['rows', 'icon-buttons', 'buttons', 'property-rows', 'link-rows'];
const SECTIONS_PER_SCAN = 8;
const [HALF, QUARTER] = [2, 4].map((parts) => Math.ceil(CATALOGUE_SECTIONS.length / parts));

type Width = keyof typeof WIDTHS;
type Theme = (typeof THEMES)[number];

function toHex(value: string) {
  if (value === 'rgba(0, 0, 0, 0)') return 'transparent';
  const srgb = value.startsWith('color(srgb ') && value.match(/\d[\d.e-]*/g);
  const channels = srgb
    ? srgb.map((channel) => Number(channel) * 255)
    : (value.match(/[\d.]+/g) ?? []).slice(0, 3).map(Number);
  return `#${channels.map((channel) => Math.round(channel).toString(16).padStart(2, '0')).join('')}`;
}

const channel = (hex: string, i: number) => parseInt(hex.slice(i, i + 2) || 'ff', 16);
const near = (a: string, b: string) =>
  a === b ||
  (a.startsWith('#') &&
    b.startsWith('#') &&
    [1, 3, 5, 7].every((i) => Math.abs(channel(a, i) - channel(b, i)) <= 1));

const located = (sample: string) => (sample.startsWith('[') ? sample : `[data-sample="${sample}"]`);

async function read(page: Page, {sample, part}: Expectation, properties: string[]) {
  const sampleBox = page.locator(located(sample)).first();
  await expect(sampleBox).toBeVisible();
  return sampleBox.evaluate(
    (element, [part, properties]) => {
      const [, selector, pseudo] = /^(.*?)(::before|::after)?$/.exec(part)!;
      const target = selector ? element.querySelector(selector) : element;
      if (!target) return null;
      const style = getComputedStyle(target, pseudo ?? null);
      const box = target.getBoundingClientRect();
      const values: Record<string, string> = {
        width: String(box.width),
        height: String(box.height),
        words: target.textContent ?? '',
      };
      for (const property of properties)
        if (!(property in values))
          values[property] = style.getPropertyValue(
            property.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`),
          );
      return values;
    },
    [part ?? '', properties] as const,
  );
}

type Area = {left: number; right: number; top: number; bottom: number; corner: string};

async function paintedArea(page: Page, sample: string, kind: 'fill' | 'ring') {
  return page.locator(`[data-sample="${sample}"]`).evaluate((host, kind): Area | null => {
    const border = getComputedStyle(host);
    for (const pseudo of [null, '::before', '::after']) {
      const style = getComputedStyle(host, pseudo);
      if (pseudo && style.content === 'none') continue;
      const painted =
        kind === 'ring'
          ? style.outlineStyle !== 'none'
          : style.backgroundColor !== 'rgba(0, 0, 0, 0)';
      if (!painted) continue;
      const inset = (side: 'left' | 'right' | 'top' | 'bottom') =>
        pseudo
          ? parseFloat(style[side]) + parseFloat(border.getPropertyValue(`border-${side}-width`))
          : 0;
      return {
        left: inset('left'),
        right: inset('right'),
        top: inset('top'),
        bottom: inset('bottom'),
        corner: style.borderTopLeftRadius,
      };
    }
    return null;
  }, kind);
}

const colourAt = (value: (typeof COLOURS)[string], width: Width, theme: Theme) =>
  width === 'wide' ? value[`${theme}Wide`] : value[theme];

const isSameHover = (a: Expectation | undefined, b: Expectation | undefined) =>
  Boolean(a?.opensOnHover && b?.opensOnHover && a.opener === b.opener);

async function openSample(page: Page, expected: Expectation, previous?: Expectation) {
  if (!expected.opener || isSameHover(previous, expected)) return;
  const opener = page.locator(located(expected.opener));
  if (expected.opensOnHover) return opener.hover();
  await opener.click();
  await page.locator(located(expected.sample)).hover();
  if (expected.presses)
    await page
      .locator(located(expected.sample))
      .getByRole('button', {name: expected.presses})
      .click();
}

async function closeSample(page: Page, expected: Expectation, next?: Expectation) {
  if (!expected.opener || isSameHover(expected, next)) return;
  const close = page
    .locator(located(expected.sample))
    .getByRole('button', {name: expected.closedBy ?? 'Close', disabled: false});
  if (await close.count()) await close.click();
  else await page.keyboard.press('Escape');
  await expect(page.locator(located(expected.sample))).toHaveCount(0);
  if (!expected.opensOnHover)
    await expect(page.locator(`${located(expected.opener)}:focus-within`)).toHaveCount(1);
}

async function expectDrawn(page: Page, expected: Expectation, width: Width, theme: Theme) {
  const measured: Measured = {...expected.both, ...(width === 'wide' ? expected.wide : {})};
  const themeKey = (width === 'wide' ? `${theme}Wide` : theme) as keyof Expectation;
  const painted: Painted = {
    ...expected[theme],
    ...(width === 'wide' ? (expected[themeKey] as Painted | undefined) : {}),
  };
  const actual = await read(page, expected, [...Object.keys(measured), ...Object.keys(painted)]);
  expect(actual, `${expected.sample} ${expected.part ?? ''} is drawn`).not.toBeNull();
  const where = `${expected.sample}${expected.part ? ` ${expected.part}` : ''}`;
  expect(actual!.words, `${where}: words`).toBe(expected.words ?? actual!.words);
  for (const [property, value] of Object.entries(measured)) {
    const got = actual![property];
    if (typeof value === 'number')
      expect(parseFloat(got), `${where}: ${property}`).toBeCloseTo(value, 1);
    else if (property === 'fontFamily')
      expect(got.split(',')[0].replace(/"/g, ''), `${where}: ${property}`).toBe(value);
    else expect(got, `${where}: ${property}`).toBe(value);
  }
  for (const [property, value] of Object.entries(painted)) {
    const got = toHex(actual![property]);
    expect(near(got, value), `${where}: ${property} is ${got}, expected ${value}`).toBe(true);
  }
}

for (const width of Object.values(WIDTHS))
  for (const [at, sections] of sectionsBy(HALF).entries())
    test(`half ${at + 1}: every part at ${width}px draws text in its own font`, async ({page}) => {
      await page.setViewportSize({width, height: 900});
      await openCatalogue(page, {sections});
      await expectOwnFonts(page.locator('body'));
    });

for (const theme of THEMES) {
  for (const [width, pixels] of Object.entries(WIDTHS) as [Width, number][]) {
    test.describe(`catalogue, ${theme} theme at ${pixels}px`, () => {
      test.use({viewport: {width: pixels, height: 900}});

      test('every colour value', async ({page}) => {
        await openCatalogue(page, {sections: ['colour'], theme});
        for (const [name, value] of Object.entries(COLOURS)) {
          const colour = colourAt(value, width, theme);
          await expectDrawn(
            page,
            {sample: `colour-${name}`, [theme]: {backgroundColor: colour}},
            'phone',
            theme,
          );
        }
      });

      test('every text style', async ({page}) => {
        await openCatalogue(page, {sections: ['type'], theme});
        for (const expected of TEXT_STYLES) await expectDrawn(page, expected, width, theme);
      });

      for (const [component, expectations] of Object.entries(COMPONENTS)) {
        test(component, async ({page}) => {
          await openCatalogue(page, {sections: COMPONENT_SECTIONS[component], theme});
          for (const [at, expected] of expectations.entries()) {
            await openSample(page, expected, expectations[at - 1]);
            await expectDrawn(page, expected, width, theme);
            await closeSample(page, expected, expectations[at + 1]);
          }
        });
      }

      test('every focus ring traces the area its hover or press fills', async ({page}) => {
        await openCatalogue(page, {sections: RING_SECTIONS, theme});
        expect(await paintedArea(page, 'row-hover', 'fill')).toEqual(ROW_FILL);
        for (const [fill, ring] of RING_TRACES_FILL) {
          const filled = await paintedArea(page, fill, 'fill');
          const ringed = await paintedArea(page, ring, 'ring');
          expect(filled, `${fill} fills an area`).not.toBeNull();
          expect(ringed, `${ring} draws a ring around ${JSON.stringify(filled)}`).toEqual(filled);
        }
      });

      for (const sections of sectionsBy(SECTIONS_PER_SCAN))
        test(`${sections.join(', ')} meet WCAG 2.2 AA`, async ({page}) => {
          await openCatalogue(page, {sections, theme});
          await expectAccessible(page);
        });
    });
  }

  for (const width of [320, 390, 999, 1000, 1440])
    for (const [at, sections] of sectionsBy(HALF).entries())
      test(`${theme} theme, half ${at + 1}: nothing scrolls sideways at ${width}px`, async ({
        page,
      }) => {
        await page.setViewportSize({width, height: 900});
        await openCatalogue(page, {sections, theme});
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
      });
}

for (const [sample, widths] of Object.entries(NARROW_ROW))
  for (const [width, expected] of Object.entries(widths))
    test(`${sample} at ${width}px: the title and the whole amount above the date and the detail`, async ({
      page,
    }) => {
      await page.setViewportSize({width: Number(width), height: 900});
      await openCatalogue(page, {sections: ['lists']});
      const parts = await page.locator(located(sample)).evaluate((row) => {
        const left = row.getBoundingClientRect().left;
        const [date, main, amounts] = row.children;
        const [amount, second] = amounts.childElementCount ? amounts.children : [amounts];
        const [mark, text] = main.children;
        const [title, detail] = text.children;
        return Object.fromEntries(
          Object.entries({row, mark, title, amount, date, detail, ...(second && {second})}).map(
            ([name, part]) => {
              const box = part.getBoundingClientRect();
              const top = box.top - row.getBoundingClientRect().top;
              return [name, [box.left - left, top, box.width, box.height].map(Math.round)];
            },
          ),
        );
      });
      expect(parts).toEqual(expected);
    });

test('a total drawn from the figures file looks the same as from the whole typeface', async ({
  page,
}) => {
  await openCatalogue(page, {sections: ['total']});
  for (const sample of ['total', 'figure-pair']) {
    const figures = page.locator(located(sample));
    await expect(figures).toBeVisible();
    const drawnFrom = (family: string) =>
      figures.evaluate(async (element, family) => {
        for (const figure of element.querySelectorAll<HTMLElement>('.font-figure'))
          figure.style.fontFamily = `"${family}"`;
        const faces = await document.fonts.load(`1em "${family}"`, '0');
        return faces.map(({status}) => status);
      }, family);
    expect(await drawnFrom('Newsreader Variable')).toEqual(['loaded']);
    const whole = await figures.screenshot();
    expect(await drawnFrom('Newsreader Figures')).toEqual(['loaded']);
    expect((await figures.screenshot()).equals(whole), sample).toBe(true);
  }
});

for (const sample of ['text-row', 'text-identity'])
  test(`${sample}: Greek text is drawn with letters that load once it appears`, async ({page}) => {
    await openCatalogue(page, {sections: ['type']});
    const name = page.locator(located(sample));
    const greek = () =>
      page.evaluate(async () => {
        await document.fonts.ready;
        return [...document.fonts].flatMap(({family, status}) =>
          /Inter Greek/.test(family) && status !== 'unloaded' ? [status] : [],
        );
      });
    await expect(name).toBeVisible();
    expect(await greek()).toEqual([]);
    await name.evaluate((element) => (element.textContent = 'Παράδειγμα'));
    await expect.poll(greek).toEqual(['loaded']);
  });

test('an amount that does not fit beside its label goes whole on the next line', async ({page}) => {
  await openCatalogue(page, {sections: ['lists']});
  for (const sample of ['row-line-wrapped', 'group-heading-wrapped']) {
    const [label, amount] = await page.locator(located(sample)).evaluate((line) =>
      [...line.firstElementChild!.children].map((part) => {
        const {top, bottom, height, width} = part.getBoundingClientRect();
        return {top, bottom, height, width};
      }),
    );
    expect(amount.top, sample).toBeGreaterThanOrEqual(label.bottom - 1);
    expect(amount.height, sample).toBeLessThan(24);
    expect(amount.width, sample).toBeLessThanOrEqual(176);
  }
});

test("a bank's widest initials stay inside its round mark at usual and at 150% text", async ({
  page,
}) => {
  await openCatalogue(page, {sections: ['lists']});
  const mark = (state: string) => page.locator(`[data-sample="bank-mark-${state}"] > span`);
  for (const [atSize, size] of [
    [atUsualText, 31],
    [atLargeText, 32],
  ] as const)
    await atSize(page, async () => {
      expect(await roomAroundLetters(mark('initials'))).toBeGreaterThan(1);
      for (const state of ['initials', 'logo', 'unnamed'])
        expect((await boxOf(mark(state))).width).toBeCloseTo(size, 1);
    });
});

for (const {width, alike} of [
  {
    width: 390,
    alike: [
      ['bones', 'row-dated'],
      ['bones-large', 'row-line-large'],
    ],
  },
  {
    width: 1280,
    alike: [
      ['bones', 'row-dated'],
      ['bones', 'row-line-detail'],
      ['bones-large', 'row-line-large'],
      ['bones-cells', 'row-cells-usual'],
      ['bones-dated', 'row-cells-usual'],
      ['bones-dated-one', 'row-dated-one'],
    ],
  },
])
  for (const percent of [100, 125, 150])
    test(`grey rows are as high as the rows they stand for at ${width}px and ${percent}% text`, async ({
      page,
    }) => {
      await page.setViewportSize({width, height: 900});
      await openCatalogue(page, {sections: ['lists', 'loading', 'ways']});
      const heightOf = async (place: string) => (await boxOf(page.locator(place).first())).height;
      await atTextSize(page, percent, async () => {
        for (const [grey, real] of alike) {
          const row = await heightOf(`[data-sample="${grey}"] [data-bone-row]`);
          expect(row, real).toBeCloseTo(await heightOf(`[data-sample="${real}"]`), 0);
        }
        expect(await heightOf('[data-sample="way-bone"]')).toBeCloseTo(
          await heightOf('[data-sample="row-way"] > *'),
          0,
        );
      });
    });

for (const text of [atUsualText, atLargeText])
  test(`the small dock has its icons in the middle and no names ${text === atUsualText ? 'at usual text' : 'at 150% text'}`, async ({
    page,
  }) => {
    await page.emulateMedia({reducedMotion: 'no-preference'});
    await page.setViewportSize({width: 390, height: 900});
    await openCatalogue(page, {sections: ['navigation']});
    await text(page, async () => {
      const dock = page.locator('[data-sample="nav-small"]');
      await animationsSettled(dock);
      const full = await boxOf(dock);
      const surface = await boxOf(dock.locator('[data-dock-surface]'));
      expect(surface.height).toBeCloseTo(full.height * 0.9, 1);
      expect(surface.y + surface.height).toBeCloseTo(full.y + full.height, 1);
      const icon = await boxOf(dock.locator('svg').first());
      expect(icon.y + icon.height / 2).toBeCloseTo(surface.y + surface.height / 2, 0);
      await expect(dock.getByText('Home', {exact: true})).toHaveCSS('opacity', '0');
    });
  });

for (const width of [320, 390])
  for (const [at, sections] of sectionsBy(HALF).entries())
    test(`half ${at + 1} of the sections: at ${width}px an icon whose label is hidden sits in the middle of its button`, async ({
      page,
    }) => {
      await page.setViewportSize({width, height: 900});
      await openCatalogue(page, {sections});
      const offCentre = await page.locator('button, a').evaluateAll((controls) => {
        const alone = controls.filter(
          (control) =>
            control.querySelectorAll('svg').length === 1 &&
            (control as HTMLElement).checkVisibility() &&
            [...control.querySelectorAll('*'), control]
              .filter((element) => !element.closest('svg'))
              .every(
                (element) =>
                  element.getBoundingClientRect().width <= 1 ||
                  ![...element.childNodes].some((node) => node.nodeType === 3),
              ),
        );
        return {
          checked: alone.length,
          off: alone.flatMap((control) => {
            const box = control.getBoundingClientRect();
            const icon = control.querySelector('svg')!.getBoundingClientRect();
            const gap = icon.left + icon.width / 2 - (box.left + box.width / 2);
            return Math.abs(gap) > 0.6 ? [`${control.outerHTML.slice(0, 80)} by ${gap}px`] : [];
          }),
        };
      });
      expect(offCentre.checked).toBeGreaterThan(4);
      expect(offCentre.off).toEqual([]);
    });

test('a waiting button keeps focus, says it is busy and ignores presses', async ({page}) => {
  await openCatalogue(page, {sections: ['buttons']});
  await page.evaluate(() => {
    document.addEventListener('submit', (event) => {
      event.preventDefault();
      document.body.dataset.submitted = 'true';
    });
  });
  const waiting = page.locator('[data-sample="primary-busy"]');
  await waiting.focus();
  await expect(waiting).toBeFocused();
  await expect(waiting).toHaveAttribute('aria-busy', 'true');
  await expect(waiting).toHaveAttribute('aria-disabled', 'true');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Space');
  const box = (await waiting.boundingBox())!;
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await expect(page.locator('body')).not.toHaveAttribute('data-submitted');
});

test('a button keeps its place and size while it waits', async ({page}) => {
  await openCatalogue(page, {sections: ['buttons']});
  const save = page.locator('[data-sample="soft-demo"]');
  const size = async () => {
    const box = (await save.boundingBox())!;
    return {width: box.width, height: box.height};
  };
  const before = await size();
  await save.click();
  await expect(save).toHaveAttribute('aria-busy', 'true');
  await expect(save).toHaveAccessibleName('Saving…');
  expect(await size()).toEqual(before);
  await expect(save).not.toHaveAttribute('aria-busy');
  await expect(save).toHaveAccessibleName('Save');
});

test.describe('a total where the currency follows the number', () => {
  test.use({locale: 'de-DE'});

  test('shrinks only the cents', async ({page}) => {
    await openCatalogue(page, {sections: ['total']});
    const total = page.locator('[data-sample="total"] > span');
    await expect(total).toHaveText('1.879,13\u00a0€');
    await expect(total.locator('span')).toHaveText(',13');
  });
});

type Hit = {
  name: string;
  index: number;
  inside: number;
  left: number;
  right: number;
  top: number;
  bottom: number;
  leastAcross: number;
  shrunkByPress: boolean;
  keepsOwnBox: boolean;
  clippedBy?: string;
  missedAt: string[];
};

// Chromium: clientWidth and clientHeight round to whole pixels, so the padding box comes from the fractional border box.
async function hitAreas(page: Page) {
  return page
    .locator('button:not([data-day]:disabled), a, [data-field]')
    .filter({visible: true})
    .evaluateAll((controls) =>
      controls
        .filter(
          (control) =>
            control.getClientRects().length > 0 &&
            !control.closest('[data-passes-under]') &&
            getComputedStyle(control).pointerEvents !== 'none',
        )
        .map((control, index, shown): Hit => {
          control.scrollIntoView({block: 'center'});
          const box = control.getBoundingClientRect();
          const hit = {left: box.left, right: box.right, top: box.top, bottom: box.bottom};
          const border = getComputedStyle(control);
          const padding = {
            left: box.left + parseFloat(border.borderLeftWidth),
            right: box.right - parseFloat(border.borderRightWidth),
            top: box.top + parseFloat(border.borderTopWidth),
            bottom: box.bottom - parseFloat(border.borderBottomWidth),
          };
          for (const pseudo of ['::before', '::after']) {
            const style = getComputedStyle(control, pseudo);
            if (style.content === 'none' || style.position !== 'absolute') continue;
            hit.left = Math.min(hit.left, padding.left + parseFloat(style.left));
            hit.right = Math.max(hit.right, padding.right - parseFloat(style.right));
            hit.top = Math.min(hit.top, padding.top + parseFloat(style.top));
            hit.bottom = Math.max(hit.bottom, padding.bottom - parseFloat(style.bottom));
          }
          const scrolled = {x: scrollX, y: scrollY};
          for (
            let parent = control.parentElement;
            parent && parent !== document.scrollingElement;
            parent = parent.parentElement
          ) {
            scrolled.x += parent.scrollLeft;
            scrolled.y += parent.scrollTop;
          }
          let clippedBy: string | undefined;
          if (hit.left < 0 || hit.right > document.documentElement.clientWidth)
            clippedBy = 'the screen';
          for (
            let parent = control.parentElement;
            parent && !clippedBy;
            parent = parent.parentElement
          ) {
            const {overflowX, overflowY} = getComputedStyle(parent);
            if (overflowX === 'visible' && overflowY === 'visible') continue;
            const edge = parent.getBoundingClientRect();
            if (
              hit.left < edge.left ||
              hit.right > edge.right ||
              hit.top < edge.top ||
              hit.bottom > edge.bottom
            )
              clippedBy = parent.tagName;
          }
          const isTextButton = (one: Element) => one.matches('[data-variant="text"]');
          const inset = (from: number, to: number) => [from + 1, (from + to) / 2, to - 1];
          const keepsOwnBox =
            isTextButton(control) &&
            inset(box.top, box.bottom).every((y) =>
              inset(box.left, box.right).every((x) =>
                control.contains(document.elementFromPoint(x, y)),
              ),
            );
          const shrunkByPress = control.matches('[data-force~="press"]');
          const middle = {x: (hit.left + hit.right) / 2, y: (hit.top + hit.bottom) / 2};
          const edges = {
            top: [middle.x, hit.top + 1],
            bottom: [middle.x, hit.bottom - 1],
            left: [hit.left + 1, middle.y],
            right: [hit.right - 1, middle.y],
          };
          const missedAt = shrunkByPress
            ? []
            : Object.entries(edges)
                .filter(([, [x, y]]) => {
                  const taker = document.elementFromPoint(x, y);
                  const owner = taker?.closest('button, a');
                  const isShared = keepsOwnBox && owner && isTextButton(owner);
                  return !control.contains(taker) && !isShared;
                })
                .map(([edge]) => edge);
          const name =
            control.dataset.sample ??
            control.getAttribute('aria-label') ??
            control.textContent?.trim().slice(0, 30) ??
            '';
          return {
            name,
            index,
            inside: shown.findIndex((other) => other !== control && other.contains(control)),
            left: hit.left + scrolled.x,
            right: hit.right + scrolled.x,
            top: hit.top + scrolled.y,
            bottom: hit.bottom + scrolled.y,
            leastAcross: control.matches('[data-day]') ? 38 : 44,
            shrunkByPress,
            keepsOwnBox,
            clippedBy,
            missedAt,
          };
        }),
    );
}

const isSmall = (hit: Hit) =>
  !hit.shrunkByPress && (hit.right - hit.left < hit.leastAcross || hit.bottom - hit.top < 44);

const overlaps = (a: Hit, b: Hit) =>
  !(a.keepsOwnBox && b.keepsOwnBox) &&
  a.index !== b.inside &&
  b.index !== a.inside &&
  Math.min(a.right, b.right) - Math.max(a.left, b.left) > 0.5 &&
  Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 0.5;

const withMouse = (browser: Browser, width: number) =>
  browser.newPage({
    viewport: {width, height: 900},
    baseURL: test.info().project.use.baseURL,
    ...INPUTS.mouse,
  });

for (const width of [320, 390, 1280]) {
  test.describe(`catalogue on a touch screen ${width}px wide`, () => {
    test.use({viewport: {width, height: 900}, hasTouch: true, isMobile: true});

    for (const [at, sections] of sectionsBy(HALF).entries())
      test(`half ${at + 1} of the sections: every control takes presses across 44 px, a calendar day across 38, without overlap or clipping`, async ({
        page,
      }) => {
        await openCatalogue(page, {sections});
        const hits = await hitAreas(page);
        expect(hits.length).toBeGreaterThan(40);
        expect(hits.filter(isSmall).map((hit) => hit.name)).toEqual([]);
        expect(
          hits.filter((hit) => hit.clippedBy).map((hit) => `${hit.name} by ${hit.clippedBy}`),
        ).toEqual([]);
        const crossing = hits.flatMap((hit, i) =>
          hits
            .slice(i + 1)
            .filter((other) => overlaps(hit, other))
            .map((other) => `${hit.name} × ${other.name}`),
        );
        expect(crossing).toEqual([]);
        expect(
          hits
            .filter((hit) => hit.missedAt.length)
            .map((hit) => `${hit.name}: ${hit.missedAt.join(', ')}`),
        ).toEqual([]);
      });

    for (const [at, sections] of sectionsBy(QUARTER).entries())
      test(`quarter ${at + 1} of the sections: option rows, places to go, property rows that can be changed, fields and days of the month grow to 44 px tall; every other control is drawn the same size and place as with a mouse`, async ({
        page,
        browser,
      }) => {
        const mouse = await withMouse(browser, width);
        const drawn = (on: Page) =>
          on.locator('button, a, input').evaluateAll((controls) =>
            controls.map((control) => {
              const grows = Object.entries({
                '[data-folded]': 50,
                '[data-property]': 46,
                '[data-option], [data-field] > input, [data-variant="field"], [data-sample^="day-grid"] [data-day], [data-sample^="row-place"]': 44,
              }).reduce((height, [grown, to]) => (control.matches(grown) ? to : height), 0);
              const box = control.getBoundingClientRect();
              return {
                name:
                  control.textContent?.trim().slice(0, 20) || control.getAttribute('aria-label'),
                grows,
                across: `${box.left} ${box.width}`,
                height: Number(box.height.toFixed(2)),
              };
            }),
          );
        for (const on of [page, mouse]) await openCatalogue(on, {sections});
        const onTouch = await drawn(page);
        const onMouse = await drawn(mouse);
        expect(onTouch.length).toBeGreaterThan(40);
        expect(onTouch.filter((control) => control.grows).length).toBeGreaterThan(3);
        expect(onTouch).toEqual(
          onMouse.map((control) => ({...control, height: Math.max(control.grows, control.height)})),
        );
        await mouse.close();
      });

    test('the options of an open menu grow to 44 px tall', async ({page, browser}) => {
      const mouse = await withMouse(browser, width);
      for (const on of [page, mouse]) await openCatalogue(on, {sections: ['menus']});
      const optionHeights = async (on: Page) => {
        await on.locator('[data-sample="menu-open"]').click();
        const options = on.locator('[data-option]');
        await expect(options.first()).toBeVisible();
        return options.evaluateAll((rows) => rows.map((row) => row.getBoundingClientRect().height));
      };
      const optionsWithMouse = await optionHeights(mouse);
      expect(optionsWithMouse.length).toBeGreaterThan(3);
      expect(await optionHeights(page)).toEqual(
        optionsWithMouse.map((height) => Math.max(44, height)),
      );
      await mouse.close();
    });
  });
}

const INPUTS = {touch: {hasTouch: true, isMobile: true}, mouse: {hasTouch: false, isMobile: false}};

for (const [input, device] of Object.entries(INPUTS)) {
  for (const width of [390, 1280]) {
    for (const theme of ['light', 'dark'] as const) {
      test.describe(`pressing by ${input}, ${theme} theme at ${width}px`, () => {
        test.use({viewport: {width, height: 900}, ...device});

        // Chromium: headless, it never sets :active from synthetic touches.
        for (const [at, sections] of sectionsBy(HALF).entries())
          test(`half ${at + 1} of the sections: every control draws its press apart from rest and hover; a disabled or waiting one draws none`, async ({
            page,
          }) => {
            await openCatalogue(page, {sections, theme});
            const unanswered = await page.locator('button, a').evaluateAll((controls, mouse) => {
              const own = controls.map((control) => control.getAttribute('data-force'));
              const looks = (force: string) => {
                for (const control of controls) control.setAttribute('data-force', force);
                return controls.map((control) =>
                  [null, '::before', '::after']
                    .map((pseudo) => {
                      const style = getComputedStyle(control, pseudo);
                      return [style.scale, style.opacity, style.filter, style.backgroundColor].join(
                        ' ',
                      );
                    })
                    .join(' | '),
                );
              };
              const atRest = looks('');
              const hovered = mouse ? looks('hover') : atRest;
              const pressed = looks(mouse ? 'hover press' : 'press');
              for (const [index, control] of controls.entries()) {
                const force = own[index];
                if (force === null) control.removeAttribute('data-force');
                else control.setAttribute('data-force', force);
              }
              return controls.flatMap((control, index) => {
                const name = (control as HTMLElement).dataset.sample ?? control.textContent?.trim();
                if (control.matches(':disabled, [aria-disabled="true"]'))
                  return pressed[index] !== atRest[index] || hovered[index] !== atRest[index]
                    ? [`${name} reacts`]
                    : [];
                if (pressed[index] === atRest[index]) return [`${name} shows no press`];
                if (mouse && pressed[index] === hovered[index])
                  return [`${name} presses like it hovers`];
                return [];
              });
            }, input === 'mouse');
            expect(unanswered).toEqual([]);
          });
      });
    }
  }
}

test('with forced colours, an unticked box, a switch, a field, the chosen tab and a message keep a visible edge', async ({
  page,
}) => {
  await page.emulateMedia({forcedColors: 'active'});
  await openCatalogue(page, {sections: ['notices', 'choices', 'switches', 'fields', 'tabs']});
  await page.locator('[data-sample="notice-failure-open"]').click();
  for (const control of [
    toasts(page),
    page.locator('[data-sample="choice-many-off"] [data-tick]'),
    page.locator('[data-sample="switch"] [data-switch-track]'),
    page.locator('[data-sample="field"] .field-ring'),
    page.locator('[data-sample="tabs"] [role=tablist] > span').last(),
  ]) {
    await expect(control).toBeVisible();
    const edge = await control.evaluate((element) => {
      const {borderTopWidth, borderTopColor, outlineWidth, outlineStyle, outlineColor} =
        getComputedStyle(element);
      const paper = getComputedStyle(document.body).backgroundColor;
      const bordered = parseFloat(borderTopWidth) > 0 && borderTopColor !== paper;
      const outlined =
        outlineStyle !== 'none' && parseFloat(outlineWidth) > 0 && outlineColor !== paper;
      return bordered || outlined;
    });
    expect(edge).toBe(true);
  }
});

for (const {width, withMotion, reduced} of [
  {width: 390, withMotion: {scale: '0.97', opacity: '1'}, reduced: {scale: '1', opacity: '0.9'}},
  {width: 1280, withMotion: {scale: '1', opacity: '0.8'}, reduced: {scale: '1', opacity: '0.8'}},
])
  test(`a press on a button and on the wordmark at ${width}px, with motion and with reduced motion`, async ({
    page,
  }) => {
    await page.setViewportSize({width, height: 900});
    await openCatalogue(page, {sections: ['buttons', 'wordmark']});
    const pressed = {'no-preference': withMotion, reduce: reduced};
    for (const reducedMotion of ['no-preference', 'reduce'] as const) {
      await page.emulateMedia({reducedMotion});
      for (const sample of ['primary-press', 'wordmark-link-press'])
        for (const [property, value] of Object.entries(pressed[reducedMotion]))
          await expect(page.locator(located(sample)), reducedMotion).toHaveCSS(property, value);
    }
  });
