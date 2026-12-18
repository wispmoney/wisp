import {type Page, expect, test} from '@playwright/test';

import {expectAccessible} from '../utils/accessibility';
import {
  COLOURS,
  COMPONENTS,
  DRAWN_FROM_WIDE,
  type Expectation,
  type Measured,
  type Painted,
  RING_TRACES_FILL,
  ROW_FILL,
  TEXT_STYLES,
} from './expected';

// Still frames: a spinning icon's box changes size as it turns.
test.use({reducedMotion: 'reduce'});

const WIDTHS = {phone: 390, wide: 1280} as const;
const THEMES = ['light', 'dark'] as const;

type Width = keyof typeof WIDTHS;
type Theme = (typeof THEMES)[number];

/** Computed colours come as `rgb(…)`, `rgba(…)` or, for mixed colours, `color(srgb …)`. */
function toHex(value: string) {
  if (value === 'rgba(0, 0, 0, 0)') return 'transparent';
  const srgb = value.match(/^color\(srgb ([\d.e-]+) ([\d.e-]+) ([\d.e-]+)\)$/);
  const channels = srgb
    ? srgb.slice(1).map((channel) => Number(channel) * 255)
    : (value.match(/[\d.]+/g) ?? []).slice(0, 3).map(Number);
  return `#${channels.map((channel) => Math.round(channel).toString(16).padStart(2, '0')).join('')}`;
}

const near = (a: string, b: string) =>
  a === b ||
  (a.startsWith('#') &&
    b.startsWith('#') &&
    [1, 3, 5].every(
      (i) => Math.abs(parseInt(a.slice(i, i + 2), 16) - parseInt(b.slice(i, i + 2), 16)) <= 1,
    ));

async function read(page: Page, {sample, part}: Expectation, properties: string[]) {
  const sampleBox = page.locator(`[data-sample="${sample}"]`).first();
  await expect(sampleBox).toBeVisible();
  return sampleBox.evaluate(
    (element, [part, properties]) => {
      const pseudo = part === '::before' || part === '::after' ? part : null;
      const target = part && !pseudo ? element.querySelector(part) : element;
      if (!target) return null;
      const style = getComputedStyle(target, pseudo);
      const box = target.getBoundingClientRect();
      const values: Record<string, string> = {
        width: String(box.width),
        height: String(box.height),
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

/** Where a sample paints its fill (`kind` 'fill') or its focus ring ('ring'), on itself or on its ::before. */
async function paintedArea(page: Page, sample: string, kind: 'fill' | 'ring') {
  return page.locator(`[data-sample="${sample}"]`).evaluate((host, kind): Area | null => {
    for (const pseudo of [null, '::before', '::after']) {
      const style = getComputedStyle(host, pseudo);
      if (pseudo && style.content === 'none') continue;
      const painted =
        kind === 'ring'
          ? style.outlineStyle !== 'none'
          : style.backgroundColor !== 'rgba(0, 0, 0, 0)';
      if (!painted) continue;
      const inset = (side: 'left' | 'right' | 'top' | 'bottom') =>
        pseudo ? parseFloat(style[side]) : 0;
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

for (const theme of THEMES) {
  for (const [width, pixels] of Object.entries(WIDTHS) as [Width, number][]) {
    test.describe(`catalogue, ${theme} theme at ${pixels}px`, () => {
      test.use({viewport: {width: pixels, height: 900}});

      test.beforeEach(async ({page}) => {
        await page.goto(`/catalogue.html?theme=${theme}`);
        await page.evaluate(() => document.fonts.ready);
      });

      test('every colour value', async ({page}) => {
        for (const [name, value] of Object.entries(COLOURS)) {
          const colour = width === 'wide' ? value[`${theme}Wide`] : value[theme];
          await expectDrawn(
            page,
            {sample: `colour-${name}`, [theme]: {backgroundColor: colour}},
            'phone',
            theme,
          );
        }
      });

      test('every text style', async ({page}) => {
        for (const expected of TEXT_STYLES) await expectDrawn(page, expected, width, theme);
      });

      for (const [component, expectations] of Object.entries(COMPONENTS)) {
        test(component, async ({page}) => {
          for (const expected of expectations) await expectDrawn(page, expected, width, theme);
        });
      }

      test('every focus ring traces the area its hover or press fills', async ({page}) => {
        expect(await paintedArea(page, 'row-hover', 'fill')).toEqual(ROW_FILL);
        for (const [fill, ring] of RING_TRACES_FILL) {
          const filled = await paintedArea(page, fill, 'fill');
          const ringed = await paintedArea(page, ring, 'ring');
          expect(filled, `${fill} fills an area`).not.toBeNull();
          expect(ringed, `${ring} draws a ring around ${JSON.stringify(filled)}`).toEqual(filled);
        }
      });

      test('meets WCAG 2.2 AA', async ({page}) => {
        await expectAccessible(page);
      });
    });
  }

  test(`catalogue, ${theme} theme: nothing scrolls sideways from 320px to 1440px`, async ({
    page,
  }) => {
    for (const width of [320, 390, 999, 1000, 1440]) {
      await page.setViewportSize({width, height: 900});
      await page.goto(`/catalogue.html?theme=${theme}`);
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth),
        `scroll width at ${width}px`,
      ).toBe(width);
    }
  });
}

test('a waiting button keeps focus, says it is busy and ignores presses', async ({page}) => {
  await page.goto('/catalogue.html');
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
  await page.goto('/catalogue.html');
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
    await page.goto('/catalogue.html');
    const total = page.locator('[data-sample="total"] > span');
    await expect(total).toHaveText('1.879,13\u00a0€');
    await expect(total.locator('span')).toHaveText(',13');
  });
});

type Hit = {
  name: string;
  left: number;
  right: number;
  top: number;
  bottom: number;
  /** Drawn mid-press, shrunk for the moment of the press. */
  pressed: boolean;
  clippedBy?: string;
};

/** Every control's hit area: its box joined with any positioned ::before or ::after, which take presses too. */
async function hitAreas(page: Page) {
  return page.locator('button, a').evaluateAll((controls) =>
    controls.map((control): Hit => {
      const box = control.getBoundingClientRect();
      const hit = {left: box.left, right: box.right, top: box.top, bottom: box.bottom};
      for (const pseudo of ['::before', '::after']) {
        const style = getComputedStyle(control, pseudo);
        if (style.content === 'none' || style.position !== 'absolute') continue;
        hit.left = Math.min(hit.left, box.left + parseFloat(style.left));
        hit.right = Math.max(hit.right, box.right - parseFloat(style.right));
        hit.top = Math.min(hit.top, box.top + parseFloat(style.top));
        hit.bottom = Math.max(hit.bottom, box.bottom - parseFloat(style.bottom));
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
      const name =
        control.dataset.sample ??
        control.getAttribute('aria-label') ??
        control.textContent?.trim().slice(0, 30) ??
        '';
      return {name, ...hit, pressed: control.matches('[data-force~="press"]'), clippedBy};
    }),
  );
}

const overlaps = (a: Hit, b: Hit) =>
  Math.min(a.right, b.right) - Math.max(a.left, b.left) > 0.5 &&
  Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 0.5;

for (const width of [320, 390, 1280]) {
  test.describe(`catalogue on a touch screen ${width}px wide`, () => {
    test.use({viewport: {width, height: 900}, hasTouch: true, isMobile: true});

    test('every control takes presses across 44 px, without overlap or clipping', async ({
      page,
    }) => {
      await page.goto('/catalogue.html');
      const hits = await hitAreas(page);
      expect(hits.length).toBeGreaterThan(40);
      const small = hits.filter(
        (hit) => !hit.pressed && (hit.right - hit.left < 44 || hit.bottom - hit.top < 44),
      );
      expect(small.map((hit) => hit.name)).toEqual([]);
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
      if (width < 1000) return;
      for (const [sample, height] of Object.entries(DRAWN_FROM_WIDE)) {
        const box = (await page.locator(`[data-sample="${sample}"]`).boundingBox())!;
        expect(box.height, `${sample} draws ${height} px`).toBeCloseTo(height, 1);
      }
    });
  });
}
