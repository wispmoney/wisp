import {type Page, expect, test} from '@playwright/test';

import {openCatalogue} from '../utils/catalogue';

const MIDDLE = 0.5;

type Fades = Partial<Record<'top' | 'bottom' | 'left' | 'right', number>>;

async function openAt(page: Page, width: number) {
  await page.setViewportSize({width, height: 844});
  await openCatalogue(page, {sections: ['lists']});
}

const areaOf = (page: Page, sample: string) =>
  page.locator(`[data-sample="${sample}"]`).getByRole('group');

async function scrollTo(page: Page, sample: string, part: number) {
  await areaOf(page, sample).evaluate((area, share) => {
    area.scrollTop = share * (area.scrollHeight - area.clientHeight);
    area.scrollLeft = share * (area.scrollWidth - area.clientWidth);
    return new Promise((resolve) =>
      requestAnimationFrame(() => requestAnimationFrame(() => resolve(null))),
    );
  }, part);
}

const fadesOf = (page: Page, sample: string) =>
  page.locator(`[data-sample="${sample}"]`).evaluate((element): Fades =>
    Object.fromEntries(
      [...element.querySelectorAll('[data-edge-fade]')]
        .filter((strip) => strip.checkVisibility({visibilityProperty: true}))
        .map((strip) => {
          const {width, height} = strip.getBoundingClientRect();
          return [strip.getAttribute('data-edge-fade')!, Math.round(Math.min(width, height))];
        }),
    ),
  );

for (const width of [390, 1440]) {
  test(`at ${width} px, an area fades only at the edges where more follows, less deep in a short one`, async ({
    page,
  }) => {
    await openAt(page, width);
    for (const [sample, depth, before, after] of [
      ['fades', 24, 'top', 'bottom'],
      ['fades-short', 16, 'top', 'bottom'],
      ['fades-sideways', 24, 'left', 'right'],
    ] as const) {
      expect(await fadesOf(page, sample)).toEqual({[after]: depth});
      await scrollTo(page, sample, MIDDLE);
      expect(await fadesOf(page, sample)).toEqual({[before]: depth, [after]: depth});
      await scrollTo(page, sample, 1);
      expect(await fadesOf(page, sample)).toEqual({[before]: depth});
    }
    for (const sample of ['scroll-beside', 'fades-none'])
      expect(await fadesOf(page, sample)).toEqual({});
  });

  test(`at ${width} px, the fade starts under a pinned heading`, async ({page}) => {
    await openAt(page, width);
    await scrollTo(page, 'fades-pinned', MIDDLE);
    const sample = page.locator('[data-sample="fades-pinned"]');
    const heading = (await sample.locator('[data-group-heading]').boundingBox())!;
    const fade = (await sample.locator('[data-scroll-edge=under]').boundingBox())!;
    expect(fade.height).toBeCloseTo(24, 0);
    expect(fade.y).toBeCloseTo(heading.y + heading.height, 0);
    expect(await fadesOf(page, 'fades-pinned')).toEqual({bottom: 24});
  });
}

test('a row under a fade can be pressed, and a row reached with Tab is clear of both fades', async ({
  page,
}) => {
  await openAt(page, 1440);
  const area = areaOf(page, 'fades');
  await scrollTo(page, 'fades', MIDDLE);
  await area.getByRole('button').first().hover();
  const {x, y, height} = (await area.boundingBox())!;
  const pressed = await page.evaluate(
    ([left, top]) => document.elementFromPoint(left, top)?.closest('button')?.textContent,
    [x + 20, y + height - 6],
  );
  expect(pressed).toMatch(/^Example Shop/);

  await scrollTo(page, 'fades', 0);
  await area.getByRole('button').first().focus();
  for (let step = 0; step < 8; step++) {
    await page.keyboard.press('Tab');
    const row = (await area.locator('button:focus').boundingBox())!;
    const {bottom = 0} = await fadesOf(page, 'fades');
    expect(row.y + row.height).toBeLessThanOrEqual(y + height - bottom);
  }
  for (let step = 0; step < 6; step++) {
    await page.keyboard.press('Shift+Tab');
    const row = (await area.locator('button:focus').boundingBox())!;
    const {top = 0} = await fadesOf(page, 'fades');
    expect(row.y).toBeGreaterThanOrEqual(y + top);
  }
});

for (const look of [{forcedColors: 'active'}, {contrast: 'more'}] as const)
  test(`with ${Object.keys(look)[0]}, a thin line stands at each edge`, async ({page}) => {
    await page.emulateMedia(look);
    await openAt(page, 1440);
    await scrollTo(page, 'fades', MIDDLE);
    expect(await fadesOf(page, 'fades')).toEqual({top: 1, bottom: 1});
  });

test('print shows no fades', async ({page}) => {
  await openAt(page, 1440);
  await scrollTo(page, 'fades', MIDDLE);
  await page.emulateMedia({media: 'print'});
  expect(await fadesOf(page, 'fades')).toEqual({});
});
