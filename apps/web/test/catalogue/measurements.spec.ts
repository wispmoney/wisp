import {type Page, expect, test} from '@playwright/test';

import {expectAccessible} from '../utils/accessibility';
import {
  COLOURS,
  COMPONENTS,
  type Expectation,
  type Measured,
  type Painted,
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
      const target = part ? element.querySelector(part) : element;
      if (!target) return null;
      const style = getComputedStyle(target);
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

test.describe('a total where the currency follows the number', () => {
  test.use({locale: 'de-DE'});

  test('shrinks only the cents', async ({page}) => {
    await page.goto('/catalogue.html');
    const total = page.locator('[data-sample="total"] > span');
    await expect(total).toHaveText('1.879,13\u00a0€');
    await expect(total.locator('span')).toHaveText(',13');
  });
});
