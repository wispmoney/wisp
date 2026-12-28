import {type Locator, type Page, expect, test} from '@playwright/test';

import {openCatalogue} from '../utils/catalogue';

const DEPTH = 24;

const stateOf = (list: Locator) =>
  list.evaluate((sample) => {
    const {top} = sample.getBoundingClientRect();
    const edge = (kind: string) => {
      const element = sample.querySelector(`[data-scroll-edge="${kind}"]`)!;
      const box = element.getBoundingClientRect();
      const isSeen = element.checkVisibility({visibilityProperty: true}) && box.height > 0;
      return isSeen ? {at: Math.round(box.top - top), depth: Math.round(box.height)} : null;
    };
    const bottomOf = (part: Element) => Math.round(part.getBoundingClientRect().bottom - top);
    return {
      under: edge('under'),
      over: edge('over'),
      search: bottomOf(sample.querySelector('.pinned-paper')!),
      headings: [...sample.querySelectorAll('[data-group-heading]')].map(bottomOf),
    };
  });

const scrollTo = (list: Locator, top: number) =>
  list.getByRole('group').evaluate((scroller, to) => {
    scroller.scrollTop = to;
    return new Promise((resolve) =>
      requestAnimationFrame(() => requestAnimationFrame(() => resolve(null))),
    );
  }, top);

async function openList(page: Page) {
  await page.setViewportSize({width: 390, height: 844});
  await openCatalogue(page, {sections: ['lists']});
  return page.locator('[data-sample="scroll-edge"]');
}

test('on a phone, a scrolled list fades under what is pinned, and a day pushed out fades under the search line', async ({
  page,
}) => {
  const list = await openList(page);
  await scrollTo(list, 0);
  expect(await stateOf(list)).toMatchObject({under: null, over: null});

  await scrollTo(list, 120);
  const settled = await stateOf(list);
  expect(settled).toMatchObject({
    under: {at: settled.headings[0], depth: DEPTH},
    over: null,
  });

  const [first, second] = settled.headings;
  const height = first - settled.search;
  const meets = 120 + (second - height - first);
  for (const [pushed, depth] of [
    [10, 10],
    [Math.round(height / 2), Math.min(DEPTH, Math.round(height / 2))],
    [height - 6, 6],
  ]) {
    await scrollTo(list, meets + pushed);
    const {under, over, search} = await stateOf(list);
    expect(under).toBeNull();
    expect(over).toMatchObject({at: search});
    expect(Math.abs(over!.depth - depth)).toBeLessThanOrEqual(1);
  }

  await scrollTo(list, meets + height + 60);
  const next = await stateOf(list);
  expect(next).toMatchObject({under: {at: next.headings[1], depth: DEPTH}, over: null});
});

test('a pinned bar that is put away without a scroll gives its place to the fade', async ({
  page,
}) => {
  const list = await openList(page);
  await scrollTo(list, 120);
  const {headings} = await stateOf(list);
  await list
    .locator('[data-group-heading]')
    .first()
    .evaluate((bar) => {
      bar.toggleAttribute('data-put-away', true);
    });
  await expect.poll(async () => (await stateOf(list)).under?.at).toBeLessThan(headings[0]);
});

for (const look of [{forcedColors: 'active'}, {contrast: 'more'}] as const)
  test(`with ${Object.keys(look)[0]}, a thin line stands where the fade would be`, async ({
    page,
  }) => {
    await page.emulateMedia(look);
    const list = await openList(page);
    await scrollTo(list, 120);
    const {under, headings} = await stateOf(list);
    expect(under).toEqual({at: headings[0], depth: 1});
  });
