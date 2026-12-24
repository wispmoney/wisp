import {type Locator, type Page, expect, test} from '@playwright/test';

import {atLargeText, boxOf} from '../utils/layout';

const sample = (page: Page, name: string) => page.locator(`[data-sample="${name}"]`);

async function openCatalogue(page: Page, theme: 'light' | 'dark' = 'light') {
  await page.goto(`/catalogue.html?theme=${theme}`);
  await expect(sample(page, 'property-group')).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
}

const placeOf = (part: Locator) =>
  part.evaluate((element) =>
    [element, ...element.querySelectorAll('p, h2, h3, button, input')].map((one) => {
      const {top, left, width, height} = one.getBoundingClientRect();
      return [top + scrollY, left, width, height].map((value) => Math.round(value * 10) / 10);
    }),
  );

for (const [size, title] of [
  ['line', "Couldn't load your tags"],
  ['section', "Couldn't load your balance"],
  ['page', "Couldn't load transactions"],
] as const)
  test(`a failed load, ${size} size: a try that fails is said again in place, one that works hands focus on`, async ({
    page,
  }) => {
    await openCatalogue(page);
    const part = sample(page, `retry-${size}`);
    const alert = part.getByRole('alert');
    const retry = part.getByRole('button');
    await expect(alert).toContainText(title);
    await part.evaluate((element) => {
      const said: string[] = [];
      Object.assign(window, {said});
      new MutationObserver((changes) => {
        for (const {addedNodes, target} of changes) {
          const added = [...addedNodes].some(
            (node) => node instanceof Element && node.closest('[role=alert]'),
          );
          const at = target instanceof Element ? target : target.parentElement;
          if (added || at?.closest('[role=alert]')) said.push(element.textContent);
        }
      }).observe(element, {childList: true, subtree: true, characterData: true});
    });
    const said = () => page.evaluate(() => (window as unknown as {said: string[]}).said.length);
    const before = await placeOf(part);

    await retry.focus();
    await retry.press('Enter');
    await expect(retry).toHaveAttribute('aria-disabled', 'true');
    await expect(retry).toBeFocused();
    expect(await placeOf(part)).toEqual(before);
    expect(await said()).toBe(0);
    await retry.press('Enter');

    await expect(retry).not.toHaveAttribute('aria-disabled');
    await expect(retry).toBeFocused();
    await expect(alert).toContainText(title);
    await expect.poll(said).toBeGreaterThan(0);

    await retry.press('Enter');
    await expect(alert).toHaveCount(0);
    await expect(part.getByRole('button', {name: 'See all'})).toBeFocused();
  });

test('a failed load whose try works leaves focus where the person moved it', async ({page}) => {
  await openCatalogue(page);
  const part = sample(page, 'retry-section');
  const retry = part.getByRole('button');
  await retry.press('Enter');
  await expect(retry).toHaveAttribute('aria-disabled', 'true');
  await expect(retry).not.toHaveAttribute('aria-disabled');
  await retry.press('Enter');
  await expect(retry).toHaveAttribute('aria-disabled', 'true');
  const elsewhere = sample(page, 'fold').getByRole('button');
  await elsewhere.focus();
  await expect(part.getByRole('button', {name: 'See all'})).toBeVisible();
  await expect(elsewhere).toBeFocused();
});

test("a failed load says you're offline when the device is", async ({page, context}) => {
  await openCatalogue(page);
  const part = sample(page, 'retry-section');
  await context.setOffline(true);
  await part.getByRole('button').click();
  await expect(part.getByRole('alert')).toHaveText(
    /^You're offline\s*This loads once the device is back online\.$/,
  );
});

test('a row of facts takes no focus; a row to press, a fold and a switch take it once each', async ({
  page,
}) => {
  await openCatalogue(page);
  const group = sample(page, 'property-group');
  await expect(group.getByRole('term').first()).toHaveText('Account type');
  await expect(group.getByRole('definition').first()).toHaveText('Current account');
  await group.getByRole('button', {name: 'Edit', exact: true}).focus();
  const stops = [
    sample(page, 'property-editable'),
    sample(page, 'property-one-line'),
    page.getByRole('button', {name: 'Change password'}),
    page.getByRole('textbox', {name: 'Name', exact: true}),
    sample(page, 'property-save'),
  ];
  for (const stop of stops) {
    await page.keyboard.press('Tab');
    await expect(stop).toBeFocused();
  }

  const fold = sample(page, 'fold').getByRole('button');
  await fold.focus();
  await expect(fold).toHaveAttribute('aria-expanded', 'false');
  await page.keyboard.press('Enter');
  await expect(fold).toHaveAttribute('aria-expanded', 'true');
  const content = page.locator(`[id="${await fold.getAttribute('aria-controls')}"]`);
  await expect(content.getByRole('definition')).toHaveText('18 Jun 2026');
  await page.keyboard.press('Enter');
  await expect(content).toBeHidden();

  const row = sample(page, 'switch-row');
  await row.focus();
  await page.keyboard.press('Tab');
  await expect(page.getByRole('button', {name: 'Rename'})).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(sample(page, 'switch-saving')).not.toBeFocused();
});

test('saving a value in place says so without moving its row', async ({page}) => {
  await openCatalogue(page);
  const row = sample(page, 'property-field');
  const before = await placeOf(row);
  const status = row.getByRole('status');
  await expect(status).toBeEmpty();
  await sample(page, 'property-save').click();
  await expect(status).toHaveText('Saving…');
  expect(await placeOf(row)).toEqual(before);
  await expect(status).toHaveText('Saved');
  expect(await placeOf(row)).toEqual(before);
});

test('a switch row switches wherever it is pressed except on its action, and says its new state', async ({
  page,
}) => {
  await openCatalogue(page);
  const row = sample(page, 'switch-row');
  await expect(row).toHaveAccessibleName('Daily spending');
  await expect(row).toHaveAccessibleDescription('Counts in totals');
  await expect(row).toBeChecked();
  const status = page.locator('[data-sample="switch-row"] ~ [role=status]').first();
  await expect(status).toBeEmpty();
  await row.getByText('Daily spending').click();
  await expect(row).not.toBeChecked();
  await expect(status).toHaveText('Left out of totals');
  const action = page.getByRole('button', {name: 'Rename'});
  await action.click();
  await expect(row).not.toBeChecked();
  const [box, whole] = [await boxOf(action), await boxOf(row)];
  await page.mouse.click(whole.x + whole.width - 10, box.y + box.height / 2);
  await expect(row).toBeChecked();
});

test('a task that is starting keeps focus and its size, and takes no second press', async ({
  page,
}) => {
  await openCatalogue(page);
  const reconnect = sample(page, 'task-reconnect');
  const before = await placeOf(reconnect);
  await reconnect.press('Enter');
  await expect(reconnect).toHaveAccessibleName('Starting…');
  await expect(reconnect).toHaveAttribute('aria-disabled', 'true');
  await expect(reconnect).toBeFocused();
  expect(await placeOf(reconnect)).toEqual(before);
});

test('a row that opens a page is a link that can open in a new tab', async ({page}) => {
  await openCatalogue(page);
  const row = sample(page, 'row-link');
  await expect(row).toHaveRole('link');
  await expect(row).toHaveAttribute('href', '/');
  const opened = page.context().waitForEvent('page');
  await row.click({modifiers: ['ControlOrMeta']});
  await (await opened).close();
  await expect(row).toBeVisible();
});

test('on a phone a stacked control starts at the left edge of its label; two actions of a page state share one middle', async ({
  page,
}) => {
  await page.setViewportSize({width: 390, height: 900});
  await openCatalogue(page);
  const stacked = sample(page, 'property-stacked');
  const label = await boxOf(stacked.getByText('Theme'));
  const control = await boxOf(stacked.getByRole('button', {name: 'Light'}));
  expect(label.x).toBeCloseTo((await boxOf(stacked)).x, 0);
  expect(control.x).toBeCloseTo(label.x, 0);
  expect(control.y).toBeGreaterThanOrEqual(label.y + label.height);

  const actions = sample(page, 'empty-filled').getByRole('button');
  const [filled, text] = [await boxOf(actions.first()), await boxOf(actions.last())];
  expect(filled.y + filled.height / 2).toBeCloseTo(text.y + text.height / 2, 0);
});

const SHARED = ['property-rows', 'link-rows', 'task-rows', 'switch-rows', 'failed-loads', 'empty'];

test('every row, failed load and page state keeps its text inside its own width at usual and at 150% text', async ({
  page,
}) => {
  test.slow();
  const cut = () =>
    page.evaluate(
      (ids) =>
        ids.flatMap((id) =>
          [
            ...document.querySelectorAll<HTMLElement>(`[aria-labelledby="${id}"] .gap-2 > div`),
          ].flatMap((specimen) => {
            const room = specimen.getBoundingClientRect();
            const words = document.createTreeWalker(specimen, NodeFilter.SHOW_TEXT);
            const outside: string[] = [];
            while (words.nextNode()) {
              const parent = words.currentNode.parentElement!;
              if (parent.closest('.sr-only, .truncate') || !parent.checkVisibility()) continue;
              const range = document.createRange();
              range.selectNodeContents(words.currentNode);
              const {left, right} = range.getBoundingClientRect();
              if (left < room.left - 0.5 || right > room.right + 0.5)
                outside.push(words.currentNode.textContent!.slice(0, 40));
            }
            return outside;
          }),
        ),
      SHARED,
    );
  for (const width of [320, 390, 1000, 1440]) {
    await page.setViewportSize({width, height: 900});
    await openCatalogue(page);
    expect(await cut(), `at ${width}px`).toEqual([]);
    await atLargeText(page, async () => {
      expect(await cut(), `at ${width}px, 150% text`).toEqual([]);
    });
  }
});
