import {type Locator, type Page, expect, test} from '@playwright/test';

import {nextFrames} from '../utils/bank-refresh';
import {openCatalogue as openSections} from '../utils/catalogue';
import {
  allOf,
  animationsSettled,
  atLargeText,
  atUsualText,
  bandAcross,
  boxOf,
  layoutShifts,
} from '../utils/layout';
import {themeColour} from '../utils/panel-chart';
import {coloursIn, isLike, tokenOf} from '../utils/pixels';

const sample = (page: Page, name: string) => page.locator(`[data-sample="${name}"]`);

const SECTIONS = [
  'buttons',
  'rows',
  'property-rows',
  'link-rows',
  'task-rows',
  'switch-rows',
  'failed-loads',
  'empty',
  'choices',
];
const openCatalogue = (page: Page, theme?: 'light' | 'dark') =>
  openSections(page, {sections: SECTIONS, theme});

const placesIn = (part: Locator) =>
  part.evaluate((element) =>
    [element, ...element.querySelectorAll('[role=alert], p, h2, h3, button, input')].map((one) => {
      const {top, left, width, height} = one.getBoundingClientRect();
      return {top: top + scrollY, left, width, height};
    }),
  );

const pressArea = (control: Locator) =>
  control.evaluate((element) => {
    const {left, top, width, height} = element.getBoundingClientRect();
    const reach = getComputedStyle(element, '::after');
    return {
      left: left + parseFloat(reach.left),
      right: left + width - parseFloat(reach.right),
      top: top + scrollY + parseFloat(reach.top),
      height: height - parseFloat(reach.top) - parseFloat(reach.bottom),
    };
  });

const wordsAt = (part: Locator, words: string) =>
  part.evaluate((element, words) => {
    const texts = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
    while (texts.nextNode()) {
      if (!texts.currentNode.textContent!.startsWith(words)) continue;
      const range = document.createRange();
      range.selectNodeContents(texts.currentNode);
      const {left, right, top, bottom} = range.getBoundingClientRect();
      return {left, right, top, bottom};
    }
    throw new Error(`No text starts with ${words}`);
  }, words);

async function openWithRetriesHeld(page: Page) {
  await page.clock.install();
  await openSections(page, {sections: ['property-rows', 'failed-loads']});
  await page.clock.pauseAt(Date.now() + 1_000);
}

for (const [size, title] of [
  ['line', "Couldn't load your tags"],
  ['section', "Couldn't load your balance"],
  ['page', "Couldn't load transactions"],
] as const)
  test(`a failed load, ${size} size: a try that fails is said again in place, one that works hands focus on`, async ({
    page,
  }) => {
    await openWithRetriesHeld(page);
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
    const before = await placesIn(part);
    const area = await pressArea(retry);

    await retry.focus();
    await retry.press('Enter');
    await expect(retry).toHaveAttribute('aria-disabled', 'true');
    await expect(retry).toHaveAccessibleName('Trying again…');
    await expect(retry).toBeFocused();
    expect(layoutShifts(before, await placesIn(part))).toEqual([]);
    expect(await pressArea(retry)).toEqual(area);
    expect(await said()).toBe(0);
    await retry.press('Enter');

    await page.clock.runFor(600);
    await expect(retry).not.toHaveAttribute('aria-disabled');
    await expect(retry).toHaveAccessibleName('Try again');
    await expect(retry).toBeFocused();
    await expect(alert).toContainText(title);
    await expect.poll(said).toBeGreaterThan(0);

    await retry.press('Enter');
    await expect(retry).toHaveAttribute('aria-disabled', 'true');
    await page.clock.resume();
    await expect(alert).toHaveCount(0);
    await expect(part.getByRole('button', {name: 'See all'})).toBeFocused();
  });

for (const {what, move, rests} of [
  {
    what: 'focus on another control',
    move: (page: Page) => sample(page, 'fold').getByRole('button').focus(),
    rests: (page: Page) => sample(page, 'fold').getByRole('button'),
  },
  {
    what: 'a press on plain text',
    move: (page: Page) => page.getByText('Fails once more, then loads').click(),
    rests: (page: Page) => page.locator('body'),
  },
])
  test(`${what} during a try that works keeps focus where the person put it`, async ({page}) => {
    await openWithRetriesHeld(page);
    const part = sample(page, 'retry-section');
    const retry = part.getByRole('button');
    await retry.press('Enter');
    await expect(retry).toHaveAttribute('aria-disabled', 'true');
    await page.clock.runFor(600);
    await expect(retry).not.toHaveAttribute('aria-disabled');
    await retry.press('Enter');
    await expect(retry).toHaveAttribute('aria-disabled', 'true');
    await move(page);
    await page.clock.resume();
    await expect(part.getByRole('button', {name: 'See all'})).toBeVisible();
    await nextFrames(page);
    await expect(rests(page)).toBeFocused();
  });

test("a failed load says you're offline when the device is, in every size and without a code or a time", async ({
  page,
}) => {
  await openCatalogue(page);
  const offline = page.frameLocator('iframe[title="Failed loads without a connection"]');
  const failed = (size: string) => offline.locator(`[data-sample="failed-offline-${size}"]`);
  await expect(failed('line')).toHaveText(
    /^Couldn't load your tags\. You're offline\.\s*Try againTrying again…$/,
  );
  for (const size of ['section', 'page'])
    await expect(failed(size)).toHaveText(
      /^You're offline\s*This loads once the device is back online\.\s*Try again(Trying again…)?$/,
    );
  const icon = await boxOf(failed('page').locator('svg').first());
  expect([icon.width, icon.height]).toEqual([24, 24]);
  await expect(offline.locator('main')).toHaveCSS(
    'background-color',
    await themeColour(offline, 'paper'),
  );
});

test('a row of facts takes no focus; a row to press, a fold and a switch take it once each, also while saving, but not when off', async ({
  page,
}) => {
  await openCatalogue(page);
  const group = sample(page, 'property-group');
  await expect(group.getByRole('term').first()).toHaveText('Account type');
  await expect(group.getByRole('definition').first()).toHaveText('Current account');
  await group.getByRole('button', {name: 'Edit', exact: true}).focus();
  const stops = [
    sample(page, 'property-editable'),
    sample(page, 'property-icon'),
    sample(page, 'property-one-line'),
    page.getByRole('button', {name: 'Change password'}),
    sample(page, 'property-field').getByRole('textbox', {name: 'Name', exact: true}),
    sample(page, 'property-save'),
  ];
  for (const stop of stops) {
    await page.keyboard.press('Tab');
    await expect(stop).toBeFocused();
  }
  await page.keyboard.press('Shift+Tab');
  await expect(sample(page, 'property-field').locator('[data-field]')).toHaveCSS(
    'outline-style',
    'solid',
  );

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
  const saving = sample(page, 'switch-saving');
  await expect(saving).toBeFocused();
  await expect(saving).toHaveAccessibleDescription('Saving…');
  await page.keyboard.press('Space');
  await expect(saving).toBeChecked();
  await page.keyboard.press('Tab');
  await expect(sample(page, 'switch-why-off')).not.toBeFocused();
});

test('saving a value in place says so without moving its row', async ({page}) => {
  await openCatalogue(page);
  const row = sample(page, 'property-field');
  const before = await placesIn(row);
  const status = row.getByRole('status');
  await expect(status).toBeEmpty();
  await sample(page, 'property-save').click();
  await expect(status).toHaveText('Saving…');
  expect(layoutShifts(before, await placesIn(row))).toEqual([]);
  await expect(status).toHaveText('Saved');
  expect(layoutShifts(before, await placesIn(row))).toEqual([]);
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

test('a switch whose second line still loads says what it waits for', async ({page}) => {
  await openCatalogue(page);
  await expect(sample(page, 'switch-waiting')).toHaveAccessibleDescription('Looking for them');
});

test('a task that is starting keeps focus and its size, and takes no second press', async ({
  page,
}) => {
  await openCatalogue(page);
  const reconnect = sample(page, 'task-reconnect').getByRole('button');
  const before = await placesIn(reconnect);
  await reconnect.press('Enter');
  await expect(reconnect).toHaveAccessibleName('Starting…');
  await expect(reconnect).toHaveAttribute('aria-disabled', 'true');
  await expect(reconnect).toBeFocused();
  expect(layoutShifts(before, await placesIn(reconnect))).toEqual([]);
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

test('on a phone a stacked control starts at the left edge of its label', async ({page}) => {
  await page.setViewportSize({width: 390, height: 900});
  await openCatalogue(page);
  const stacked = sample(page, 'property-stacked');
  const label = await boxOf(stacked.getByText('Theme'));
  const control = await boxOf(stacked.getByRole('button', {name: 'Light'}));
  expect(label.x).toBeCloseTo((await boxOf(stacked)).x, 0);
  expect(control.x).toBeCloseTo(label.x, 0);
  expect(control.y).toBeGreaterThanOrEqual(label.y + label.height);
});

test('two actions of a page state share one middle', async ({page}) => {
  await page.setViewportSize({width: 390, height: 900});
  await openCatalogue(page);
  const actions = sample(page, 'empty-filled').getByRole('button');
  const [filled, text] = [await boxOf(actions.first()), await boxOf(actions.last())];
  expect(filled.y + filled.height / 2).toBeCloseTo(text.y + text.height / 2, 0);
});

const sizesAt = (widths: number[]) =>
  widths.flatMap((width) => [
    {width, text: atUsualText, at: `${width}px`},
    {width, text: atLargeText, at: `${width}px, 150% text`},
  ]);

test('a line without an action keeps its height on one line, and room above and below once it wraps or its text is larger', async ({
  page,
}) => {
  await openSections(page, {sections: ['lists']});
  const roomIn = (name: string) =>
    sample(page, name)
      .locator(':scope > div')
      .evaluate((row) => {
        const line = row.getBoundingClientRect();
        const parts = [...row.children].map((part) => part.getBoundingClientRect());
        return {
          height: line.height,
          wraps: parts[1].top >= parts[0].bottom - 1,
          room: Math.min(
            ...parts.map(({top, bottom}) => Math.min(top - line.top, line.bottom - bottom)),
          ),
        };
      });
  for (const [width, height] of [
    [320, 64],
    [390, 64],
    [999, 64],
    [1440, 51],
  ]) {
    await page.setViewportSize({width, height: 900});
    for (const name of ['row-line', 'row-line-detail'])
      expect(await roomIn(name), `${name} at ${width}px`).toMatchObject({height, wraps: false});
    for (const text of [atUsualText, atLargeText])
      await text(page, async () => {
        expect((await roomIn('row-line-wrapped')).wraps).toBe(true);
        for (const name of ['row-line', 'row-line-detail', 'row-line-wrapped'])
          expect((await roomIn(name)).room, `${name} at ${width}px`).toBeGreaterThanOrEqual(6);
      });
  }
});

test('from 1000 px, a row on two lines keeps its height, and room above and below at 150% text', async ({
  page,
}) => {
  await page.setViewportSize({width: 1280, height: 900});
  await openSections(page, {sections: ['lists']});
  for (const name of ['row-dated', 'row-cells'])
    expect((await boxOf(sample(page, name))).height, name).toBe(51);
  await atLargeText(page, async () => {
    for (const name of ['row-dated', 'row-cells']) {
      const room = await sample(page, name).evaluate((row) => {
        const line = row.getBoundingClientRect();
        return Math.min(
          ...[...row.querySelectorAll('span')]
            .map((part) => part.getBoundingClientRect())
            .filter(({width}) => width > 1)
            .map(({top, bottom}) => Math.min(top - line.top, line.bottom - bottom)),
        );
      });
      expect(room, name).toBeGreaterThanOrEqual(6);
    }
  });
});

test('Try again on a page stands in its middle, and in every block 24 px from an action beside it', async ({
  page,
}) => {
  test.slow();
  await openCatalogue(page);
  for (const {width, text, at} of sizesAt([320, 360, 390, 430, 1440])) {
    await page.setViewportSize({width, height: 900});
    await text(page, async () => {
      const alone = sample(page, 'retry-page');
      const title = await wordsAt(alone, "Couldn't");
      const icon = await boxOf(alone.locator('button svg'));
      const words = await wordsAt(alone, 'Try again');
      expect((icon.x + words.right) / 2, at).toBeCloseTo((title.left + title.right) / 2, 0);
      const waiting = sample(page, 'text-busy-middle');
      const [ring, busy] = [await pressArea(waiting), await wordsAt(waiting, 'Trying')];
      expect(busy.left - ring.left, at).toBeGreaterThan(3);
      expect(ring.right - busy.right, at).toBeGreaterThan(3);
      const start = sample(page, 'text-busy-start');
      await start.focus();
      const [box, said] = [await boxOf(start), await wordsAt(start, 'Trying')];
      const outline = await start.evaluate((button) => {
        const {outlineStyle, outlineWidth, outlineOffset} = getComputedStyle(button, '::after');
        return {
          outlineStyle,
          inside: parseFloat(outlineWidth) === -parseFloat(outlineOffset),
          width: parseFloat(outlineWidth),
        };
      });
      expect(outline, at).toMatchObject({outlineStyle: 'solid', inside: true});
      const before = said.left - box.x - outline.width;
      const after = box.x + box.width - outline.width - said.right;
      expect(Math.min(before, after), at).toBeGreaterThanOrEqual(1);
      const {x} = await boxOf(start.locator('svg'));
      expect(said.left, at).toBeLessThan(x + 0.5);
      expect(said.left > x - 0.5 || after < 3.1, at).toBe(true);
    });
  }
  await page.setViewportSize({width: 390, height: 900});
  for (const [name, beside] of [
    ['failed-page', 'Clear filters'],
    ['failed-section', 'Close'],
  ]) {
    const pair = sample(page, name);
    const [first, second] = [await wordsAt(pair, 'Try again'), await wordsAt(pair, beside)];
    expect(second.left - first.right, name).toBeCloseTo(24, 0);
    const [retry, other] = await Promise.all(
      (await allOf(pair.getByRole('button'))).map((button) => pressArea(button)),
    );
    expect(other.left, name).toBeGreaterThanOrEqual(retry.right - 0.1);
  }
});

test('Try again below a one-line failure starts where its sentence starts, a full line lower', async ({
  page,
}) => {
  await page.setViewportSize({width: 320, height: 900});
  await openCatalogue(page);
  await atLargeText(page, async () => {
    const line = sample(page, 'failed-line');
    const [sentence, action] = [await wordsAt(line, "Couldn't"), await wordsAt(line, 'Try again')];
    expect(action.left).toBeCloseTo(sentence.left, 0);
    const lineHeight = await line
      .getByRole('alert')
      .evaluate((element) => parseFloat(getComputedStyle(element).lineHeight));
    const middle = ({top, bottom}: typeof action) => (top + bottom) / 2;
    expect(middle(action) - middle(sentence)).toBeGreaterThanOrEqual(lineHeight);
  });
});

test('Try again beside a narrow one-line failure is one line high, and stays so while it tries', async ({
  page,
}) => {
  await page.setViewportSize({width: 320, height: 900});
  await openCatalogue(page);
  await atLargeText(page, async () => {
    const line = sample(page, 'failed-line');
    await line.evaluate((element) => (element.style.width = '132px'));
    const retry = line.getByRole('button');
    const oneLine = await retry.evaluate((element) => {
      const {lineHeight} = getComputedStyle(element);
      return parseFloat(lineHeight);
    });
    const {height} = await boxOf(retry);
    expect(height).toBeLessThan(oneLine * 1.5);
    await retry.click();
    await expect(retry).toHaveAttribute('aria-busy', 'true');
    expect((await boxOf(retry)).height).toBeCloseTo(height, 0);
  });
});

test('a failure in a header is as high with a long title as with a short one, also while it tries again', async ({
  page,
}) => {
  await openSections(page, {sections: ['failed-loads']});
  const usual = await boxOf(sample(page, 'failed-header'));
  const long = sample(page, 'failed-header-long');
  expect(layoutShifts(usual.height, (await boxOf(long)).height)).toEqual([]);
  const retry = long.getByRole('button');
  await retry.click();
  await expect(retry).toHaveAttribute('aria-busy', 'true');
  expect(layoutShifts(usual.height, (await boxOf(long)).height)).toEqual([]);
});

test('a control that wraps under its label starts below it, and keeps clear of the action beside it', async ({
  page,
}) => {
  await openCatalogue(page);
  const row = sample(page, 'property-field');
  const field = row.locator('[data-field]');
  let wrapped = 0;
  const measure = async (at: string) => {
    const label = await boxOf(row.locator('> :first-child'));
    const box = await boxOf(field);
    const together = box.x >= label.x + label.width;
    wrapped += Number(!together);
    expect(together || box.y >= label.y + label.height, at).toBe(true);
    const save = await pressArea(sample(page, 'property-save'));
    const sameLine = save.top < box.y + (await page.evaluate(() => scrollY)) + box.height;
    expect(!sameLine || save.left >= box.x + box.width, at).toBe(true);
    const long = sample(page, 'property-action-wrapped');
    const [name, action] = [
      await boxOf(long.getByRole('term')),
      await boxOf(long.getByRole('button')),
    ];
    expect(action.y, at).toBeGreaterThanOrEqual(name.y + name.height);
    const value = await boxOf(long.getByText('Set', {exact: true}));
    expect(value.y - name.y - name.height, at).toBeLessThan(14);
  };
  for (const width of [260, 320, 390]) {
    await page.setViewportSize({width, height: 900});
    await measure(`${width}px`);
    await atLargeText(page, () => measure(`${width}px, 150% text`));
  }
  expect(wrapped).toBeGreaterThanOrEqual(3);
});

test('a filled button keeps its height at 150% text on one line, and room above and below a label that wraps', async ({
  page,
}) => {
  await page.setViewportSize({width: 320, height: 900});
  await openCatalogue(page);
  const button = sample(page, 'empty-filled-long').getByRole('button');
  const oneLine = await boxOf(button);
  expect(oneLine.height).toBe(48);
  await atLargeText(page, async () => {
    expect((await boxOf(sample(page, 'primary'))).height).toBe(48);
    const [box, label] = [await boxOf(button), await boxOf(button.locator('> span'))];
    expect(box.height).toBeGreaterThan(oneLine.height);
    expect(label.y - box.y).toBeGreaterThanOrEqual(5.9);
    expect(box.y + box.height - label.y - label.height).toBeGreaterThanOrEqual(5.9);
  });
});

test('in forced colours the open row keeps an edge that other rows lack', async ({page}) => {
  await page.emulateMedia({forcedColors: 'active'});
  await openCatalogue(page);
  const edge = (name: string) =>
    sample(page, name).evaluate((row) => getComputedStyle(row, '::before').borderTopWidth);
  expect(await edge('row-link-selected-rest')).toBe('1px');
  expect(await edge('row-link')).toBe('0px');
});

test('titles of link rows start at one place with and without an amount', async ({page}) => {
  await openCatalogue(page);
  for (const {width, text, at} of sizesAt([320, 390, 1000, 1440])) {
    await page.setViewportSize({width, height: 900});
    await text(page, async () => {
      const plain = await wordsAt(sample(page, 'row-link'), 'Example Shop');
      const priced = await wordsAt(sample(page, 'row-link-amount'), 'Example Market');
      expect(priced.left, at).toBeCloseTo(plain.left, 1);
    });
  }
});

test('property rows whose text wraps keep 14 px between them', async ({page}) => {
  await page.setViewportSize({width: 390, height: 900});
  await openCatalogue(page);
  const rows = page.locator('[data-sample="property-unbroken"], [data-sample="property-wrapped"]');
  await expect(rows).toHaveCount(2);
  const [upper, lower] = await rows.evaluateAll((both) =>
    both.map((row) => {
      const words = document.createRange();
      words.selectNodeContents(row);
      const lines = [...words.getClientRects()].filter(({width}) => width > 0);
      const inner = [...row.querySelectorAll('dt, dd, span')].map((part) =>
        part.getBoundingClientRect(),
      );
      return {
        lines: lines.length,
        top: Math.min(...inner.map(({top}) => top)),
        bottom: Math.max(...inner.map(({bottom}) => bottom)),
      };
    }),
  );
  expect(upper.lines).toBeGreaterThan(2);
  expect(lower.top - upper.bottom).toBeGreaterThanOrEqual(13.9);
});

test('a bill waiting for a bank shows the longest text that fits on its line, and says the whole of it', async ({
  page,
}) => {
  await page.setViewportSize({width: 1440, height: 900});
  await openCatalogue(page);
  const bill = (at: number) => sample(page, 'row-awaiting').getByRole('link').nth(at);
  const [one, two, , longOne, longTwo] = [0, 1, 2, 3, 4].map(bill);
  await expect(one).toHaveText('Example WaterNo data yet from Example Bank€24.00');
  await expect(two.getByText('No data yet from Example Bank and Sample Bank')).toBeVisible();
  await expect(longOne.getByText(/^No data yet from \S/)).toBeVisible();
  await expect(longTwo.getByText('No data yet from 2 banks', {exact: true})).toBeVisible();
  await expect(longTwo).toHaveAccessibleName(/No data yet from .+ and .+ 2/);

  await page.setViewportSize({width: 320, height: 900});
  await atLargeText(page, async () => {
    await expect(longTwo.getByText('No data yet', {exact: true})).toBeVisible();
    await expect(longTwo).toHaveAccessibleName(/No data yet from .+ and .+ 2/);
  });
});

const SHARED = ['property-rows', 'link-rows', 'task-rows', 'switch-rows', 'failed-loads', 'empty'];

for (const width of [320, 390, 1000, 1440])
  test(`every row, failed load and page state at ${width}px keeps its text inside its own width at usual and at 150% text`, async ({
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
                if (!words.currentNode.textContent!.trim()) continue;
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
    await page.setViewportSize({width, height: 900});
    await openCatalogue(page);
    expect(await cut()).toEqual([]);
    await atLargeText(page, async () => {
      expect(await cut(), '150% text').toEqual([]);
    });
  });

for (const [width, at] of [
  [320, atUsualText],
  [320, atLargeText],
  [1440, atUsualText],
  [1440, atLargeText],
] as const)
  test(`at ${width}px${at === atLargeText ? ' and 150% text' : ''} a row that leads to choices is as high with a long value as with none, its label whole, the value cut at its end and a short value whole`, async ({
    page,
  }) => {
    await page.setViewportSize({width, height: 900});
    await openCatalogue(page);
    await at(page, async () => {
      const none = await boxOf(sample(page, 'choice-step-empty'));
      const isCut = (part: Locator) =>
        part.evaluate((element) => element.scrollWidth > element.clientWidth);
      const short = sample(page, 'choice-step-short').getByText('Any', {exact: true});
      expect(await isCut(short), 'a short value').toBe(false);
      const arrow = sample(page, 'choice-step-short').locator('svg').last();
      const [value, end] = await Promise.all([short, arrow].map(boxOf));
      expect(value.x + value.width, 'a short value').toBeLessThanOrEqual(end.x);
      for (const name of ['choice-step-long', 'choice-step-unbroken']) {
        const row = sample(page, name);
        expect((await boxOf(row)).height, name).toBeCloseTo(none.height, 1);
        const [label, value] = await Promise.all(
          [row.getByText('Category', {exact: true}), row.locator('.text-detail')].map((part) =>
            part.evaluate((element) => ({
              isCut: element.scrollWidth > element.clientWidth,
              middle: element.getBoundingClientRect().top + element.clientHeight / 2,
            })),
          ),
        );
        expect(label.isCut, name).toBe(false);
        expect(value.isCut, name).toBe(true);
        expect(Math.abs(value.middle - label.middle), name).toBeLessThan(3);
      }
    });
  });

test('a chosen option has a check and coloured text on a clear row in every list, and forced colours keep the check', async ({
  page,
}) => {
  await openCatalogue(page);
  const fill = (row: Locator) =>
    row.evaluate((element) => {
      const {backgroundColor, borderTopWidth} = getComputedStyle(element, '::before');
      return {backgroundColor, borderTopWidth};
    });
  const clear = {backgroundColor: 'rgba(0, 0, 0, 0)', borderTopWidth: '0px'};
  const chosen = [
    sample(page, 'search-list').getByRole('option', {selected: true}).first(),
    sample(page, 'search-one').getByRole('option', {selected: true}),
    sample(page, 'choice-checked'),
  ];
  for (const option of chosen) {
    expect(await fill(option)).toEqual(clear);
    await expect(option.locator('svg').last()).toBeVisible();
  }
  const open = await fill(sample(page, 'row-selected'));
  expect(open.backgroundColor).not.toBe(clear.backgroundColor);
  await chosen[1].hover();
  await expect
    .poll(async () => (await fill(chosen[1])).backgroundColor)
    .not.toBe(clear.backgroundColor);

  await page.mouse.move(0, 0);
  await expect.poll(() => fill(chosen[1])).toEqual(clear);
  await sample(page, 'search-one').getByRole('combobox').focus();
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowUp');
  await expect
    .poll(async () => (await fill(chosen[1])).backgroundColor)
    .not.toBe(clear.backgroundColor);

  await page.emulateMedia({forcedColors: 'active'});
  for (const option of chosen) await expect(option.locator('svg').last()).toBeVisible();
});

for (const theme of ['light', 'dark'] as const) {
  test(`in the ${theme} theme a pinned heading's line keeps its colour across the whole text column`, async ({
    page,
  }) => {
    await page.setViewportSize({width: 390, height: 900});
    await openSections(page, {sections: ['lists'], theme});
    const heading = sample(page, 'pinned-heading').locator('[data-group-heading]');
    await heading.hover();
    const line = await heading.evaluate((element) => getComputedStyle(element).borderTopColor);
    const {x, y, width} = await boxOf(heading);
    const top = await coloursIn(page, {x, y, width, height: 1});
    expect(new Set(top.map((colour) => `rgb(${colour.join(', ')})`))).toEqual(new Set([line]));
  });

  for (const state of ['data-highlighted', 'data-picked', 'data-selected', 'focused'])
    test(`in the ${theme} theme a pinned heading covers the whole tint and outline of a ${state.replace('data-', '')} row under it`, async ({
      page,
    }) => {
      await page.setViewportSize({width: 390, height: 900});
      await openSections(page, {sections: ['lists'], theme});
      await page.addStyleTag({content: '*, ::before { transition: none !important }'});
      const pinned = sample(page, 'pinned-heading');
      const heading = pinned.locator('[data-group-heading]');
      const row = pinned.getByRole('button');
      await row.evaluate((element) => element.removeAttribute('data-highlighted'));
      await heading.hover();
      const alone = await bandAcross(heading);
      await page.keyboard.press('Shift');
      await row.evaluate((element, name) => {
        element.toggleAttribute(name, true);
        if (name === 'focused') element.focus({preventScroll: true});
      }, state);
      for (const [under, lift] of [
        ['its lower edge', '0 0'],
        ['its line', '0 -2rem'],
      ]) {
        await row.evaluate((element, by) => (element.style.translate = by), lift);
        expect((await bandAcross(heading)).equals(alone), `under ${under}`).toBe(true);
      }
    });
}

test('a scroll bar stands over the pinned heading it runs past', async ({page}) => {
  await page.setViewportSize({width: 1440, height: 900});
  await openSections(page, {sections: ['lists']});
  const area = sample(page, 'scroll-pinned');
  await area.locator('[data-group-heading]').hover();
  const thumb = area.locator('[data-orientation="vertical"] > *');
  await expect(thumb).toBeVisible();
  const [bar, heading] = [await boxOf(thumb), await boxOf(area.locator('[data-group-heading]'))];
  expect(bar.y).toBeLessThan(heading.y + heading.height);
  expect(bar.x).toBeLessThan(heading.x + heading.width + 12);
  await animationsSettled(area);
  const paper = await tokenOf(page, 'paper');
  const across = await coloursIn(page, {
    x: Math.ceil(bar.x),
    y: Math.round(bar.y + bar.height / 2),
    width: Math.floor(bar.width),
    height: 1,
  });
  expect(across.filter((colour) => isLike(colour, paper))).toEqual([]);
});

for (const width of [390, 1440])
  for (const at of [atUsualText, atLargeText])
    test(`at ${width}px${at === atLargeText ? ' and large text' : ''}, a heading's icon stands level with its capitals`, async ({
      page,
    }) => {
      await page.setViewportSize({width, height: 900});
      await openSections(page, {sections: ['lists']});
      await at(page, async () => {
        const off = await sample(page, 'group-heading-icon')
          .locator('h2')
          .evaluate((heading) => {
            const mark = document.createElement('span');
            mark.style.display = 'inline-block';
            heading.querySelector('span')!.append(mark);
            const baseline = mark.getBoundingClientRect().bottom;
            mark.remove();
            const context = document.createElement('canvas').getContext('2d')!;
            const {fontWeight, fontSize, fontFamily} = getComputedStyle(heading);
            context.font = `${fontWeight} ${fontSize} ${fontFamily}`;
            const capitals = context.measureText('L').actualBoundingBoxAscent;
            const icon = heading.querySelector('svg')!.getBoundingClientRect();
            return icon.top + icon.height / 2 - (baseline - capitals / 2);
          });
        expect(Math.abs(off)).toBeLessThanOrEqual(1);
      });
    });
