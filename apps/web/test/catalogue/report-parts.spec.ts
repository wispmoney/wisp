import {type Locator, type Page, expect, test} from '@playwright/test';

import {animationsSettled, atLargeText, atUsualText, boxOf, fingerOn} from '../utils/layout';

const PHONE = {width: 390, height: 844};
const WIDE = {width: 1280, height: 900};
const SIZES = {phone: PHONE, wide: WIDE};

async function openCatalogue(page: Page) {
  await page.goto('/catalogue.html?theme=light');
  await expect(page.locator('[data-bars="Every state"]')).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
}

const line = (page: Page, state: string) => page.locator(`[data-line="${state}"]`);
const bars = (page: Page, state: string) => page.locator(`[data-bars="${state}"]`);
const slider = (part: Locator) => part.getByRole('slider');
const button = (page: Page, name: string | RegExp) => page.getByRole('button', {name, exact: true});
const layer = (page: Page) => page.locator('[data-layer]');

const inside = async (locator: Locator) => {
  await locator.evaluate((element) => element.scrollIntoView({block: 'center'}));
  const box = await boxOf(locator);
  return (share: number) => ({x: box.x + box.width * share, y: box.y + box.height / 2});
};

const historyLength = (page: Page) => page.evaluate(() => history.length);

test.describe('reading a chart', () => {
  test('a pressed or dragged bar is read above the chart, keys walk the bars, Escape goes back to the last one, and Enter opens its transactions', async ({
    page,
  }) => {
    await openCatalogue(page);
    const part = bars(page, 'Every state');
    const chart = slider(part);
    const reading = part.locator('[data-chart-reading]');
    const places = () =>
      part.evaluate((element) =>
        [...element.querySelectorAll('[role="slider"], button')].map((one) => {
          const {x, y, width, height} = one.getBoundingClientRect();
          return [x, y, width, height].map(Math.round).join();
        }),
      );
    const at = await inside(chart);
    const requests: string[] = [];
    page.on('request', (request) => {
      if (['fetch', 'xhr', 'document'].includes(request.resourceType()))
        requests.push(request.url());
    });
    const steps = await historyLength(page);
    const before = await places();

    await expect(chart).toHaveAttribute(
      'aria-valuetext',
      'October 2026, so far, Spent €610.10, Average month €1,035.00',
    );
    await expect(reading).toContainText('October 2026, so far €610.10');

    await page.mouse.click(at(2.5 / 7).x, at(0).y);
    await expect(reading).toContainText('June 2026, some days missing €1,120.50');
    await page.mouse.move(at(2.5 / 7).x, at(0).y);
    await page.mouse.down();
    await page.mouse.move(at(3.5 / 7).x, at(0).y, {steps: 4});
    await page.mouse.up();
    await expect(chart).toHaveAttribute('aria-valuetext', 'July 2026, no data');
    await expect(reading).toHaveText('July 2026 No data');
    await expect(part.getByRole('link')).toHaveCount(0);
    expect(await places()).toEqual(before);

    for (const [key, month] of [
      ['ArrowRight', 'August 2026'],
      ['ArrowLeft', 'July 2026'],
      ['Home', 'April 2026'],
      ['ArrowLeft', 'April 2026'],
      ['End', 'October 2026'],
      ['ArrowRight', 'October 2026'],
      ['Home', 'April 2026'],
      ['Escape', 'October 2026'],
    ]) {
      await chart.press(key);
      await expect(reading, key).toContainText(month);
    }
    expect(requests).toEqual([]);
    expect(await historyLength(page)).toBe(steps);

    const opened = page.evaluate(
      () =>
        new Promise((resolve) => {
          document.addEventListener(
            'click',
            (event) => {
              event.preventDefault();
              event.stopPropagation();
              resolve((event.target as Element).closest('a')?.getAttribute('href'));
            },
            {capture: true, once: true},
          );
        }),
    );
    await chart.press('Enter');
    expect(await opened).toMatch(/\/transactions$/);
    await expect(part.getByRole('link', {name: 'Show transactions'})).toHaveAttribute(
      'href',
      /\/transactions$/,
    );
  });

  test('keys walk a line day by day or a week at a time, past days without data', async ({
    page,
  }) => {
    await openCatalogue(page);
    const chart = slider(line(page, 'Missing days, not compared'));
    await expect(chart).toHaveAttribute('aria-valuetext', '4 Oct, €991.20');
    for (const [key, said] of [
      ['ArrowRight', '5 Oct, no data'],
      ['PageUp', '12 Oct, €1,089.10'],
      ['PageDown', '5 Oct, no data'],
      ['End', '19 Oct, no data'],
      ['Home', '1 Oct, €950.00'],
      ['Escape', '4 Oct, €991.20'],
    ]) {
      await chart.press(key);
      await expect(chart, key).toHaveAttribute('aria-valuetext', said);
    }
  });

  test.describe('by touch', () => {
    test.use({viewport: PHONE, hasTouch: true});

    for (const [kind, partOf, first] of [
      ['bars', (page: Page) => bars(page, 'Every state'), /^October 2026/],
      ['line', (page: Page) => line(page, 'Balance crossing zero'), /^31 Oct/],
    ] as const)
      test(`${kind}: a tap or a sideways drag reads, and a finger scrolling past reads nothing`, async ({
        page,
      }) => {
        await openCatalogue(page);
        const chart = slider(partOf(page));
        let at = await inside(chart);
        const said = () => chart.getAttribute('aria-valuetext');
        await expect(chart).toHaveAttribute('aria-valuetext', first);

        const finger = await fingerOn(page);
        const scrolled = () => page.evaluate(() => scrollY);
        const top = await scrolled();
        await finger.down(at(0.2));
        await finger.moveTo({y: at(0.2).y - 160});
        await finger.lift();
        await expect.poll(scrolled).toBeGreaterThan(top + 60);
        await expect(chart).toHaveAttribute('aria-valuetext', first);

        at = await inside(chart);
        await page.touchscreen.tap(at(0.02).x, at(0.02).y);
        await expect(chart).not.toHaveAttribute('aria-valuetext', first);
        const tapped = await said();
        const still = await scrolled();
        await finger.down(at(0.1));
        await finger.moveTo({x: at(0.7).x});
        const dragged = await said();
        expect(dragged).not.toBe(tapped);
        await finger.lift();
        expect(await said()).toBe(dragged);
        expect(await scrolled()).toBe(still);
        expect(new URL(page.url()).pathname).toBe('/catalogue.html');
      });
  });
});

test('a line is drawn for every state of its days', async ({page}) => {
  await openCatalogue(page);
  const drawn = (state: string) =>
    line(page, state).evaluate((element) => {
      const slider = element.querySelector('[role="slider"], [role="img"]')!;
      const area = slider.getBoundingClientRect();
      const lines = [...element.querySelectorAll<SVGPathElement>('[data-chart-line]')];
      const boxes = [...lines, ...element.querySelectorAll('[data-chart-missing]')].map((one) =>
        one.getBoundingClientRect(),
      );
      return {
        role: slider.getAttribute('role'),
        lines: lines.length,
        missing: element.querySelectorAll('[data-chart-missing]').length,
        unfinished: element.querySelectorAll('[data-chart-unfinished]').length,
        fits: boxes.every(
          (box) =>
            box.left >= area.left - 1 && box.right <= area.right + 1 && box.top >= area.top - 1,
        ),
      };
    });
  const seen = {role: 'slider', missing: 0, unfinished: 0, fits: true};
  expect(await drawn('Missing days, not compared')).toEqual({...seen, lines: 2, missing: 2});
  expect(await drawn('No data yet')).toEqual({...seen, lines: 0, missing: 1});
  expect(await drawn('No days')).toEqual({...seen, role: 'img', lines: 0, missing: 1});
  expect(await drawn('One day')).toEqual({...seen, lines: 1});
  expect(await drawn('A day alone between gaps')).toEqual({...seen, lines: 3, missing: 2});
  expect(await drawn('Balance crossing zero')).toEqual({...seen, lines: 1});
  expect(await drawn('The same every day, still running')).toEqual({
    ...seen,
    lines: 1,
    unfinished: 1,
  });
  expect(await drawn('A year of days')).toEqual({...seen, lines: 1, unfinished: 1});
  const rooms = await page
    .locator('[data-line]')
    .evaluateAll((all) => all.map((one) => Math.round(one.getBoundingClientRect().height)));
  expect(new Set(rooms).size).toBe(1);
});

test('a flat line and a day alone have ink', async ({page}) => {
  await openCatalogue(page);
  const flat = line(page, 'The same every day, still running').locator('[data-chart-line]');
  await expect(flat).toHaveAttribute('stroke', /^url/);
  const units = await flat.evaluate((path) => {
    const id = /#(.*)\)/.exec(path.getAttribute('stroke')!)![1];
    return document.getElementById(id)!.getAttribute('gradientUnits');
  });
  expect(units).toBe('userSpaceOnUse');
});

test('bars take their room before they load, without periods and in every state', async ({
  page,
}) => {
  await openCatalogue(page);
  for (const size of [PHONE, WIDE]) {
    await page.setViewportSize(size);
    const heights = await Promise.all(
      ['Every state', 'Loading', 'No periods'].map(
        async (state) => (await boxOf(bars(page, state))).height,
      ),
    );
    expect(new Set(heights.map(Math.round)).size, `${size.width}px`).toBe(1);
  }
  await expect(bars(page, 'Loading').getByRole('button', {name: 'Figures'})).toBeDisabled();
  await expect(bars(page, 'No periods').getByRole('img')).toHaveAccessibleName(
    'Spending by period, no data',
  );
});

test('bars stand on zero, go below it for a refund, and stay under a usual line above them', async ({
  page,
}) => {
  await openCatalogue(page);
  const boxesOf = (state: string, selector: string) =>
    bars(page, state)
      .locator(selector)
      .evaluateAll((all) =>
        all.map((one) => {
          const {top, bottom} = one.getBoundingClientRect();
          return {top, bottom};
        }),
      );
  const [may, june, , august] = await boxesOf('Refunds larger than the spending', '[data-bar]');
  expect(june.top).toBeCloseTo(may.bottom, 0);
  expect(june.bottom).toBeGreaterThan(june.top + 10);
  expect(august.bottom).toBeCloseTo(may.bottom, 0);
  const [usual] = await boxesOf('Usual above every bar', 'path[stroke-dasharray="4 4"]');
  const [plot] = await boxesOf('Usual above every bar', '[role="slider"]');
  expect(usual.top).toBeGreaterThanOrEqual(plot.top);
  for (const bar of await boxesOf('Usual above every bar', '[data-bar]'))
    expect(bar.top).toBeGreaterThan(usual.bottom);
  for (const [state, count] of [
    ['One payment', 1],
    ['Twelve months, money out and in', 24],
    ['Twenty-four months', 48],
    ['Twenty-six weeks', 26],
  ] as const)
    await expect(bars(page, state).locator('[data-bar]')).toHaveCount(count);
});

for (const width of [320, 390, 1000, 1440])
  test(`at ${width}px, axis and period labels never touch and are never cut off, at usual and 150% text`, async ({
    page,
  }) => {
    await page.setViewportSize({width, height: 900});
    await openCatalogue(page);
    for (const at of [atUsualText, atLargeText])
      await at(page, async () => {
        const faults = await page.locator('[data-line], [data-bars]').evaluateAll((parts) =>
          parts.flatMap((part) => {
            const state = part.getAttribute('data-line') ?? part.getAttribute('data-bars');
            const edge = part.getBoundingClientRect();
            const visible = (selector: string) =>
              [...part.querySelectorAll<HTMLElement>(selector)]
                .filter((one) => getComputedStyle(one).visibility === 'visible')
                .map((one) => ({text: one.textContent, box: one.getBoundingClientRect()}));
            const rows = visible('[data-chart-labels] > *');
            const axis = visible('[data-chart-axis] > span');
            const plot = part
              .querySelector('[role="slider"], [role="img"]')
              ?.getBoundingClientRect();
            return [
              ...rows.flatMap(({text, box}, i) =>
                i > 0 && box.left < rows[i - 1].box.right + 3 ? [`${state}: ${text} touches`] : [],
              ),
              ...axis.flatMap(({text, box}, i) =>
                i > 0 && box.bottom > axis[i - 1].box.top + 3 ? [`${state}: ${text} touches`] : [],
              ),
              ...[...rows, ...axis].flatMap(({text, box}) =>
                box.left < edge.left - 1 || box.right > edge.right + 1
                  ? [`${state}: ${text} is cut`]
                  : [],
              ),
              ...axis.flatMap(({text, box}) =>
                plot && box.right > plot.left ? [`${state}: ${text} is in the plot`] : [],
              ),
            ];
          }),
        );
        expect(faults).toEqual([]);
      });
  });

test('Figures lists what every bar shows, with its link, and gives the focus back', async ({
  page,
}) => {
  await openCatalogue(page);
  const part = bars(page, 'Every state');
  const opener = part.getByRole('button', {name: 'Figures'});
  await opener.press('Enter');
  const table = layer(page).getByRole('table', {name: 'Spending by period'});
  await expect(table.getByRole('row')).toHaveText([
    'PeriodSpent',
    'April 2026No data',
    'May 2026€980.00',
    'June 2026Some days missing€1,120.50',
    'July 2026No data',
    'August 2026€840.20',
    'September 2026€1,200.00',
    'October 2026So far€610.10',
    'Average month€1,035.00',
  ]);
  await expect(table.getByRole('link')).toHaveCount(5);
  await expect(table.getByRole('link', {name: '€980.00'})).toHaveAttribute(
    'href',
    /\/transactions$/,
  );
  await page.keyboard.press('Escape');
  await expect(layer(page)).toHaveCount(0);
  await expect(opener).toBeFocused();

  await bars(page, 'Twelve months, money out and in')
    .getByRole('button', {name: 'Figures'})
    .click();
  await expect(layer(page).getByRole('columnheader')).toHaveText(['Period', 'Spent', 'Income']);
  await expect(layer(page).getByRole('link')).toHaveCount(24);
});

for (const [size, viewport] of Object.entries(SIZES))
  test.describe(`choosing on a ${size}`, () => {
    test.use({viewport, reducedMotion: 'reduce'});

    test('a period is chosen by its length and by stepping, without the layer changing height', async ({
      page,
    }) => {
      await openCatalogue(page);
      const opener = button(page, 'Choose period');
      const chosen = page.getByRole('status', {name: 'Chosen period'});
      const label = layer(page).getByRole('status').first();
      await opener.press('Enter');
      await animationsSettled(layer(page));
      const {height} = await boxOf(layer(page));
      const tab = (name: string) => layer(page).getByRole('tab', {name});
      const [previous, next] = [button(page, 'Previous period'), button(page, 'Next period')];

      await expect(tab('Month')).toHaveAttribute('aria-selected', 'true');
      await expect(layer(page)).toContainText('So far, through 12 Oct');
      await expect(next).toBeDisabled();
      await expect(button(page, 'Show 1 – 31 Oct')).toBeVisible();

      await previous.press('Enter');
      await expect(label).toContainText('1 – 30 Sep');
      await expect(layer(page)).not.toContainText('So far');
      await next.press('Enter');
      await expect(label).toContainText('1 – 31 Oct');
      await expect(next).toBeFocused();
      await next.press('Enter');
      await expect(label).toContainText('1 – 31 Oct');

      await tab('Month').press('ArrowRight');
      await page.keyboard.press('Enter');
      await expect(label).toContainText('1 Oct – 31 Dec');
      await previous.click();
      await previous.click();
      await expect(label).toContainText('1 Apr – 30 Jun');
      await tab('Week').click();
      await expect(label).toContainText('29 Jun – 5 Jul');
      await button(page, 'Current week').click();
      await expect(label).toContainText('12 – 18 Oct');
      await expect(previous).toBeFocused();
      await tab('Year').click();
      await expect(label).toContainText('1 Jan – 31 Dec');
      expect((await boxOf(layer(page))).height).toBe(height);

      await button(page, 'Show 1 Jan – 31 Dec').click();
      await expect(layer(page)).toHaveCount(0);
      await expect(chosen).toHaveText('year 2026-01-01');
      await expect(opener).toBeFocused();
    });

    test('a range that cannot be shown says why, and closing chooses nothing', async ({page}) => {
      await openCatalogue(page);
      await button(page, 'Choose period').click();
      await layer(page).getByRole('tab', {name: 'Custom'}).click();
      const from = layer(page).getByRole('textbox', {name: 'From'});
      const to = layer(page).getByRole('textbox', {name: 'To'});
      await expect(from).toHaveValue('2026-10-01');
      await expect(to).toHaveValue('2026-10-12');
      const {height} = await boxOf(layer(page));
      const show = layer(page).getByRole('button', {name: /^Show/});

      for (const [first, last, submit, field, words] of [
        ['2026-10-05', '2026-10-04', () => to.press('Enter'), to, 'This is before the first day.'],
        ['2026-10-13', '2026-10-20', () => show.click(), from, 'Choose today or an earlier day.'],
        ['2016-01-01', '2026-10-01', () => to.press('Enter'), to, 'Choose at most 3,660 days.'],
      ] as const) {
        await from.fill(first);
        await to.fill(last);
        await expect(field).not.toHaveAttribute('aria-invalid', 'true');
        await submit();
        await expect(field).toHaveAccessibleDescription(words);
        await expect(field).toBeFocused();
        expect((await boxOf(layer(page))).height).toBe(height);
      }
      await button(page, 'Close').click();
      await expect(page.getByRole('status', {name: 'Chosen period'})).toHaveText(
        'month 2026-10-01',
      );

      await button(page, 'Choose period').click();
      await layer(page).getByRole('tab', {name: 'Custom'}).click();
      await from.fill('2026-09-01');
      await to.fill('2026-09-10');
      await button(page, 'Previous period').click();
      await expect(from).toHaveValue('2026-08-22');
      await to.press('Enter');
      await expect(page.getByRole('status', {name: 'Chosen period'})).toHaveText(
        'custom 2026-08-22 2026-08-31',
      );
    });

    test('accounts are ticked one by one or all at once, and none ticked cannot be shown', async ({
      page,
    }) => {
      await openCatalogue(page);
      const opener = button(page, 'Choose accounts');
      const chosen = opener.locator('xpath=following-sibling::output');
      const account = (name: RegExp) => layer(page).getByRole('button', {name});
      const [daily, savings] = [account(/^Daily account/), account(/^Savings account/)];
      await opener.press('Enter');
      await expect(savings).toHaveAccessibleName(
        /Savings account.*Sample Savings · Imported · up to 2 Oct/,
      );
      await expect(button(page, 'Show all accounts')).toBeVisible();
      await savings.press('Space');
      await expect(savings).toHaveAttribute('aria-pressed', 'false');
      await expect(layer(page)).toContainText('2 of 3');
      await button(page, 'Show 2 accounts').click();
      await expect(chosen).toHaveText('daily long');
      await expect(opener).toBeFocused();

      await opener.click();
      await button(page, 'Select all').click();
      await expect(savings).toHaveAttribute('aria-pressed', 'true');
      await button(page, 'Clear').click();
      await expect(button(page, 'Show 0 accounts')).toBeDisabled();
      await daily.click();
      await button(page, 'Show 1 account').click();
      await expect(chosen).toHaveText('daily');

      await opener.click();
      await button(page, 'Select all').click();
      await button(page, 'Show all accounts').click();
      await expect(chosen).toHaveText('every account');
    });
  });

test('unfinished choices stay when the window crosses 1000px', async ({page}) => {
  await page.setViewportSize(WIDE);
  await openCatalogue(page);
  await button(page, 'Choose period').click();
  await layer(page).getByRole('tab', {name: 'Custom'}).click();
  await layer(page).getByRole('textbox', {name: 'From'}).fill('2026-02-03');
  await page.setViewportSize(PHONE);
  await expect(page.locator('[data-layer="sheet"]')).toBeVisible();
  await expect(layer(page).getByRole('textbox', {name: 'From'})).toHaveValue('2026-02-03');
  await button(page, 'Show 3 Feb – 12 Oct').click();
  await expect(page.getByRole('status', {name: 'Chosen period'})).toHaveText(
    'custom 2026-02-03 2026-10-12',
  );

  await button(page, 'Choose accounts').click();
  await layer(page)
    .getByRole('button', {name: /^Savings account/})
    .click();
  await page.setViewportSize(WIDE);
  await expect(page.locator('[data-layer="popover"]')).toBeVisible();
  await expect(button(page, 'Show 2 accounts')).toBeVisible();
});

test('accounts still loading or not loaded say so', async ({page}) => {
  await openCatalogue(page);
  await button(page, 'Accounts still loading').click();
  await expect(layer(page).getByRole('status')).toHaveText('Loading accounts…');
  await button(page, 'Close').click();
  await button(page, 'Accounts not loaded').click();
  await expect(layer(page).getByRole('alert')).toContainText("Couldn't load bank accounts");
  await expect(layer(page).getByRole('button', {name: /^Show/})).toBeDisabled();
});
