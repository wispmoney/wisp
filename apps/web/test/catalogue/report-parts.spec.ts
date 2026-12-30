import {type Locator, type Page, expect, test} from '@playwright/test';

import {openCatalogue} from '../utils/catalogue';
import {
  animationsSettled,
  atLargeText,
  atUsualText,
  boxOf,
  fingerOn,
  scrollSettled,
} from '../utils/layout';
import {coloursIn, isLike, tokenOf} from '../utils/pixels';
import {PHONE, THEMES, WIDE, bars, button, layer, line, slider} from '../utils/report-catalogue';

const inside = async (locator: Locator) => {
  await locator.evaluate((element) => element.scrollIntoView({block: 'center'}));
  const box = await boxOf(locator);
  return (share: number) => ({x: box.x + box.width * share, y: box.y + box.height / 2});
};

const labelFaults = (page: Page) =>
  page.locator('[data-line], [data-bars]').evaluateAll((parts) =>
    parts.flatMap((part) => {
      const state = part.getAttribute('data-line') ?? part.getAttribute('data-bars');
      const edge = part.getBoundingClientRect();
      const visible = (selector: string) =>
        [...part.querySelectorAll<HTMLElement>(selector)]
          .filter((one) => getComputedStyle(one).visibility === 'visible')
          .map((one) => ({text: one.textContent, box: one.getBoundingClientRect()}));
      const rows = visible('[data-chart-labels] > *, [data-bars] [data-chart-pin]').sort(
        (one, other) => one.box.left - other.box.left,
      );
      const axis = visible('[data-chart-axis] > span');
      const plot = part.querySelector('[role="slider"], [role="img"]')?.getBoundingClientRect();
      const names = visible('[data-usual-name]');
      const drawn = [...part.querySelectorAll('[data-bar]')].map((bar) =>
        bar.getBoundingClientRect(),
      );
      return [
        ...names.flatMap(({text, box}) =>
          drawn.some((bar) => bar.top < box.bottom && bar.right > box.left && bar.left < box.right)
            ? [`${state}: ${text} covers a bar`]
            : [],
        ),
        ...rows.flatMap(({text, box}, i) =>
          i > 0 && box.left < rows[i - 1].box.right + 3 ? [`${state}: ${text} touches`] : [],
        ),
        ...axis.flatMap(({text, box}, i) =>
          i > 0 && box.bottom > axis[i - 1].box.top + 3 ? [`${state}: ${text} touches`] : [],
        ),
        ...[...rows, ...axis, ...names].flatMap(({text, box}) =>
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

const placesIn = (part: Locator) =>
  part.evaluate((element) =>
    [...element.querySelectorAll('[role="slider"], button')].map((one) => {
      const {x, y, width, height} = one.getBoundingClientRect();
      return [x, y, width, height].map(Math.round).join();
    }),
  );

const readingPlaces = (part: Locator) =>
  part.evaluate(async (chart) => {
    const reading = chart.querySelector('[data-chart-reading]')!;
    await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
    const startOf = (element: Element) => {
      const texts = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
      const words = document.createRange();
      words.selectNodeContents(texts.nextNode()!);
      const {x, y} = words.getClientRects()[0];
      return `${Math.round(x)}, ${Math.round(y)}`;
    };
    const {x, y, width} = reading.getBoundingClientRect();
    return [
      `reading ${[x, y, width].map(Math.round).join()}`,
      `name ${startOf(reading.querySelector('p > span')!)}`,
      ...[...reading.querySelectorAll('b')].map((amount, i) => `amount ${i}: ${startOf(amount)}`),
      ...[...chart.querySelectorAll('a')].map((link) => `link ${startOf(link)}`),
    ];
  });

const throughBottomOf = async (page: Page, part: Locator, shownIn: string) => {
  const {x, y, height} = await boxOf(slider(part));
  const seen: string[] = [];
  for (let below = -6; below <= 40; below += 2) {
    const at = {x: x + 2, y: y + height + below};
    await page.mouse.move(at.x, at.y);
    const now = await part.locator(shownIn).evaluate(async (reading, {x, y}) => {
      await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
      const {cursor} = getComputedStyle(document.elementFromPoint(x, y)!);
      const name = /^(\d+ )?[A-Z][a-z]+( \d{4})?/.exec(reading.textContent)?.[0];
      return `${cursor} ${name}`;
    }, at);
    if (now !== seen[seen.length - 1]) seen.push(now);
  }
  return seen;
};

const historyLength = (page: Page) => page.evaluate(() => history.length);

test.describe('reading a chart', () => {
  test('a pressed or dragged bar is read above the chart, keys walk the bars, Escape goes back to the last one, and Enter opens its transactions', async ({
    page,
  }) => {
    await openCatalogue(page, {sections: ['period-bars']});
    const part = bars(page, 'Every state');
    const chart = slider(part);
    const reading = part.locator('[data-chart-reading]');
    const places = () => placesIn(part);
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
    const pin = part.locator('[data-chart-pin]');
    await expect(pin).toHaveText('Oct');

    await page.mouse.click(at(2.5 / 7).x, at(0).y);
    await expect(reading).toContainText(/June 2026\s*€1,120\.50\s*some days missing/);
    await expect(pin).toHaveText('Jun');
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

  for (const {kind, section, partOf, shownIn, first, pressed, before, latest} of [
    {
      kind: 'bars',
      section: 'period-bars',
      partOf: (page: Page) => bars(page, 'Every state'),
      shownIn: '[data-chart-reading]',
      first: 'April 2026',
      pressed: 'June 2026',
      before: 'May 2026',
      latest: 'October 2026',
    },
    {
      kind: 'line',
      section: 'line-chart',
      partOf: (page: Page) => line(page, 'Balance crossing zero'),
      shownIn: '[data-chart-pin]',
      first: '1 Oct',
      pressed: '12 Oct',
      before: '11 Oct',
      latest: '31 Oct',
    },
  ])
    test(`${kind}: pointing with the mouse reads, and leaving, a key, scrolling or another window goes back to the pressed one`, async ({
      page,
    }) => {
      await openCatalogue(page, {sections: [section]});
      const part = partOf(page);
      const chart = slider(part);
      const reading = part.locator(shownIn);
      const at = await inside(chart);
      const point = (share: number) => page.mouse.move(at(share).x, at(share).y);
      const leave = async () => page.mouse.move(at(0.5).x, (await boxOf(chart)).y - 12);
      const cursors = () =>
        chart.evaluate((area) => [
          ...new Set([area, ...area.querySelectorAll('*')].map((e) => getComputedStyle(e).cursor)),
        ]);
      const requests: string[] = [];
      page.on('request', (request) => requests.push(request.url()));
      const places = await placesIn(part);

      await point(0.01);
      await expect(reading).toContainText(first);
      await expect(chart).toHaveAttribute('aria-valuetext', new RegExp(`^${latest}`));
      const wayOut = await throughBottomOf(page, part, shownIn);
      expect(wayOut).toEqual([`pointer ${first}`, `auto ${latest}`]);
      await point(0.01);
      await expect(reading).toContainText(first);
      await leave();
      await expect(reading).toContainText(latest);

      await point(0.3);
      expect(await cursors()).toEqual(['pointer']);
      await page.mouse.down();
      await point(0.36);
      expect(await cursors()).toEqual(['pointer']);
      await page.mouse.up();
      await expect(reading).toContainText(pressed);
      await point(0.01);
      await expect(reading).toContainText(first);
      expect(await placesIn(part)).toEqual(places);
      await leave();
      await expect(reading).toContainText(pressed);
      expect(requests).toEqual([]);

      await point(0.01);
      await expect(reading).toContainText(first);
      await page.evaluate(() => window.dispatchEvent(new Event('blur')));
      await expect(reading).toContainText(pressed);
      await point(0.015);
      await expect(reading).toContainText(first);
      await chart.press('ArrowLeft');
      await expect(reading).toContainText(before);

      await point(0.9);
      await expect(reading).not.toContainText(before);
      await page.mouse.wheel(0, 40);
      await expect(reading).toContainText(before);
    });

  for (const [text, atText, amounts] of [
    ['usual text', atUsualText, '$1:$2'],
    ['150% text', atLargeText, 'amount'],
  ] as const)
    for (const [state, widths, viewport] of [
      ['Every state', [300, 480], 1000],
      ['Twelve months, money out and in', [480], 1000],
      ['Twenty-six weeks', [480], 1000],
      ['A long first year with missing days', [300, 480], 1000],
      ['A long first year with missing days', [240, 300], 390],
    ] as const)
      test(`at ${viewport}px pointing along the bars moves neither the line above them nor the link under them, at ${text}: ${state}`, async ({
        page,
      }) => {
        await page.setViewportSize({width: viewport, height: 722});
        await openCatalogue(page, {sections: ['period-bars']});
        const part = bars(page, state);
        await atText(page, async () => {
          for (const width of widths) {
            await part.evaluate((element, px) => (element.style.width = `${px}px`), width);
            const chart = slider(part);
            const at = await inside(chart);
            const count = Number(await chart.getAttribute('aria-valuemax'));
            const places = new Set<string>();
            for (let bar = 0; bar < count; bar++) {
              await page.mouse.move(at((bar + 0.5) / count).x, at(0).y);
              for (const place of await readingPlaces(part))
                places.add(place.replace(/^(amount \d+): \d+(, \d+)$/, amounts));
            }
            const parts = new Set([...places].map((place) => /^\D+(\d+:)?/.exec(place)![0]));
            expect([...places].sort(), `${width} px`).toHaveLength(parts.size);
          }
        });
      });

  test('the amount stands near a short name also when another period has missing days', async ({
    page,
  }) => {
    await openCatalogue(page, {sections: ['period-bars']});
    const part = bars(page, 'A long first year with missing days');
    const reading = part.locator('[data-chart-reading]');
    await slider(part).press('ArrowLeft');
    await expect(reading).toContainText(/2021\s*€1,150\.00/);
    await expect(reading).not.toContainText('some days missing');
    const [name, amount] = (await readingPlaces(part))
      .filter((place) => /^(name|amount)/.test(place))
      .map((place) => Number(place.match(/(\d+), \d+$/)![1]));
    expect(amount - name).toBeLessThan(130);
    await slider(part).press('Home');
    await expect(reading).toContainText(/1 – 31 Dec 2019\s*€310\.00\s*some days missing/);
  });

  test('a pen held over a chart reads nothing until it touches it', async ({page}) => {
    await openCatalogue(page, {sections: ['period-bars']});
    const part = bars(page, 'Every state');
    const at = await inside(slider(part));
    const reading = part.locator('[data-chart-reading]');
    const pen = {pointerType: 'pen', pointerId: 7, isPrimary: true, clientX: at(0.01).x};
    const shown = () =>
      reading.evaluate(
        (element) =>
          new Promise((resolve) =>
            requestAnimationFrame(() => requestAnimationFrame(() => resolve(element.textContent))),
          ),
      );
    await slider(part).dispatchEvent('pointermove', pen);
    expect(await shown()).toContain('October 2026');
    await slider(part).dispatchEvent('pointerdown', pen);
    await slider(part).dispatchEvent('pointerup', pen);
    expect(await shown()).toContain('April 2026');
  });

  test('keys walk a line day by day or a week at a time, past days without data', async ({
    page,
  }) => {
    await openCatalogue(page, {sections: ['line-chart']});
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

    for (const [kind, section, partOf, first] of [
      ['bars', 'period-bars', (page: Page) => bars(page, 'Every state'), /^October 2026/],
      ['line', 'line-chart', (page: Page) => line(page, 'Balance crossing zero'), /^31 Oct/],
    ] as const)
      test(`${kind}: a tap or a sideways drag reads, and a finger scrolling past reads nothing`, async ({
        page,
      }) => {
        await openCatalogue(page, {sections: [section]});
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
        await scrollSettled(page.locator('html'));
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
  await openCatalogue(page, {sections: ['line-chart']});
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
        carried: element.querySelectorAll('[data-chart-carried]').length,
        unfinished: element.querySelectorAll('[data-chart-unfinished]').length,
        fits: boxes.every(
          (box) =>
            box.left >= area.left - 1 && box.right <= area.right + 1 && box.top >= area.top - 1,
        ),
      };
    });
  const seen = {role: 'slider', missing: 0, carried: 0, unfinished: 0, fits: true};
  expect(await drawn('Missing days, not compared')).toEqual({...seen, lines: 2, missing: 2});
  expect(await drawn('No data yet')).toEqual({...seen, lines: 0, missing: 1});
  expect(await drawn('No days')).toEqual({...seen, role: 'img', lines: 0, missing: 1});
  expect(await drawn('One day')).toEqual({...seen, lines: 1});
  expect(await drawn('One day, no data')).toEqual({...seen, lines: 0, missing: 1});
  expect(await drawn('Carried on after the last day with data')).toEqual({
    ...seen,
    lines: 1,
    carried: 1,
    unfinished: 1,
  });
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

test('one missing day is hatched over half the plot, and no days at all over the whole', async ({
  page,
}) => {
  await openCatalogue(page, {sections: ['line-chart']});
  for (const [state, share] of [
    ['One day, no data', 0.5],
    ['No days', 1],
  ] as const) {
    const [plot, hatched] = await Promise.all(
      ['[role="slider"], [role="img"]', '[data-chart-missing]'].map((part) =>
        boxOf(line(page, state).locator(part)),
      ),
    );
    expect(hatched.width / plot.width, state).toBeCloseTo(share, 2);
    expect(hatched.x + hatched.width, state).toBeCloseTo(plot.x + plot.width, 0);
  }
});

test('a flat line and a day alone have ink, and a value carried on has a fainter line that is still read', async ({
  page,
}) => {
  await openCatalogue(page, {sections: ['line-chart']});
  const paper = await tokenOf(page, 'paper');
  const strongestInk = async (part: Locator, [from, to]: [number, number], trim: number) => {
    const box = await boxOf(part);
    const pixels = await coloursIn(page, {
      x: box.x + box.width * from - 1,
      y: box.y + trim,
      width: box.width * (to - from) + 2,
      height: box.height - 2 * trim,
    });
    return Math.max(...pixels.map((pixel) => paper[1] - pixel[1]));
  };
  const atFirstDay = async (state: string) => {
    const chart = slider(line(page, state));
    await chart.press('Home');
    await chart.evaluate((element) => element.scrollIntoView({block: 'center'}));
    return chart;
  };
  for (const [state, run, across] of [
    ['The same every day, still running', 0, [0.3, 0.6]],
    ['A day alone between gaps', 1, [0, 1]],
  ] as [string, number, [number, number]][]) {
    await atFirstDay(state);
    const drawn = line(page, state).locator('[data-chart-line]').nth(run);
    expect(await strongestInk(drawn, across, -2), state).toBeGreaterThan(120);
  }

  const carried = 'Carried on after the last day with data';
  const chart = slider(line(page, carried));
  await chart.press('End');
  await expect(chart).toHaveAttribute('aria-valuetext', '31 Oct, no data after 21 Oct');
  await atFirstDay(carried);
  expect(await strongestInk(chart, [0.4, 0.6], 8)).toBeGreaterThan(150);
  const faint = await strongestInk(chart, [0.7, 0.95], 8);
  expect(faint).toBeGreaterThan(50);
  expect(faint).toBeLessThan(110);
});

for (const theme of THEMES)
  test(`${theme}: the keyboard outline lies whole above the bars, and the usual line passes behind them`, async ({
    page,
  }) => {
    await openCatalogue(page, {sections: ['period-bars'], theme});
    const outline = await tokenOf(page, 'action');
    for (const state of ['One payment', 'Every state']) {
      const chart = slider(bars(page, state));
      await chart.press('End');
      await chart.evaluate((element) => element.scrollIntoView({block: 'center'}));
      const box = await boxOf(chart);
      const inset = 4;
      const sides = [0.02, 0.1, 0.3, 0.5, 0.7, 0.9, 0.98].flatMap((share) => {
        const [x, y] = [box.x + box.width * share, box.y + 10 + (box.height - 20) * share];
        return [
          {side: 'top', x, y: box.y, width: 1, height: inset},
          {side: 'bottom', x, y: box.y + box.height - inset, width: 1, height: inset},
          {side: 'left', x: box.x, y, width: inset, height: 1},
          {side: 'right', x: box.x + box.width - inset, y, width: inset, height: 1},
        ].map((clip) => ({...clip, share}));
      });
      for (const {side, share, ...clip} of sides) {
        const pixels = await coloursIn(page, clip);
        expect(
          pixels.some((pixel) => isLike(pixel, outline)),
          `${state}, ${side} at ${share}`,
        ).toBe(true);
      }
    }
    const part = bars(page, 'Every state');
    const usual = await tokenOf(page, 'usual');
    const lineBox = await boxOf(part.getByTestId('usual-line'));
    const hasLine = async (x: number, width: number) => {
      const y = Math.round(lineBox.y + lineBox.height / 2) - 5;
      const pixels = await coloursIn(page, {x: Math.round(x), y, width, height: 10});
      return pixels.some((pixel) => isLike(pixel, usual));
    };
    const bar = await boxOf(part.locator('[data-bar="complete"]').last());
    expect(await hasLine(bar.x + 6, Math.floor(bar.width) - 12)).toBe(false);
    expect(await hasLine(bar.x + bar.width + 2, 9)).toBe(true);
    await expect(part.locator('[data-usual-name]')).toHaveText('Average month');
    await expect(part.getByRole('list')).toHaveCount(0);
  });

for (const width of [320, 1440])
  test(`labels keep apart after another year with the same names, also when the window becomes ${width}px`, async ({
    page,
  }) => {
    await openCatalogue(page, {sections: ['period-bars']});
    await button(page, 'Show another year').click();
    await expect(slider(bars(page, 'Another year'))).toHaveAttribute(
      'aria-valuetext',
      /^December 2026/,
    );
    await page.setViewportSize({width, height: 900});
    await expect.poll(() => labelFaults(page)).toEqual([]);
  });

test('labels and bars are there as soon as a chart is', async ({page}) => {
  await page.addInitScript(() => {
    const seen = new Map<Element, number>();
    Object.assign(window, {firstDrawn: seen});
    new MutationObserver(() => {
      for (const row of document.querySelectorAll('[data-chart-labels]'))
        if (!seen.has(row))
          seen.set(
            row,
            [...row.children, ...row.parentElement!.querySelectorAll('[data-chart-pin]')].filter(
              (label) => getComputedStyle(label).visibility === 'visible',
            ).length,
          );
    }).observe(document, {childList: true, subtree: true});
  });
  await openCatalogue(page, {sections: ['line-chart', 'period-bars']});
  const drawn = await page.evaluate(() => {
    const {firstDrawn} = window as unknown as {firstDrawn: Map<Element, number>};
    return [...firstDrawn].map(([row, labels]) => labels > 0 || row.children.length === 0);
  });
  expect(drawn.length).toBeGreaterThan(15);
  expect(drawn).not.toContain(false);
});

test('a period still running is as wide as the others with its outline, and is seen when nearly zero', async ({
  page,
}) => {
  await openCatalogue(page, {sections: ['period-bars']});
  const outlined = (state: string) =>
    bars(page, state)
      .locator('[data-bar="so-far"] path')
      .evaluate((path: SVGPathElement) => {
        const {width, height} = path.getBBox();
        const edge = parseFloat(getComputedStyle(path).strokeWidth);
        return {width: width + edge, height, hollow: height - edge};
      });
  const finished = await boxOf(
    bars(page, 'Every state').locator('[data-bar="complete"] path').last(),
  );
  expect((await outlined('Every state')).width).toBeCloseTo(finished.width, 0);
  const small = await outlined('Sixty months in a category, the last one nearly zero');
  expect(small.height).toBeLessThan(6);
  expect(small.hollow).toBeGreaterThan(1);
});

test('bars take their room before they load, without periods and in every state', async ({
  page,
}) => {
  await openCatalogue(page, {sections: ['period-bars']});
  for (const size of [PHONE, WIDE]) {
    await page.setViewportSize(size);
    const heights = await Promise.all(
      ['Every state', 'Loading', 'While the place of the bars is unknown', 'No periods'].map(
        async (state) => (await boxOf(bars(page, state))).height,
      ),
    );
    expect(new Set(heights.map(Math.round)).size, `${size.width}px`).toBe(1);
  }
  await expect(bars(page, 'Loading').getByRole('button', {name: 'Month by month'})).toBeDisabled();
  await expect(bars(page, 'No periods').getByRole('img')).toHaveAccessibleName(
    'Spending by period, no data',
  );
});

test('bars stand on zero, go below it for a refund, and stay under a usual line above them', async ({
  page,
}) => {
  await openCatalogue(page, {sections: ['period-bars']});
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
  test(`at ${width}px, axis and period labels never touch and are never cut off, and the average’s name covers no bar, at usual and 150% text`, async ({
    page,
  }) => {
    await page.setViewportSize({width, height: 900});
    await openCatalogue(page, {sections: ['line-chart', 'period-bars']});
    for (const at of [atUsualText, atLargeText])
      await at(page, async () => {
        expect(await labelFaults(page)).toEqual([]);
      });
  });

test('Month by month lists what every bar shows from the newest, with its link, and gives the focus back', async ({
  page,
}) => {
  await openCatalogue(page, {sections: ['period-bars']});
  const part = bars(page, 'Every state');
  const opener = part.getByRole('button', {name: 'Month by month'});
  await opener.press('Enter');
  const table = layer(page).getByRole('table', {name: 'Spending by period'});
  await expect(table.getByRole('row')).toHaveText([
    'MonthSpent',
    'October 2026, so far€610.10',
    'September 2026€1,200.00',
    'August 2026€840.20',
    'July 2026No data',
    'June 2026, some days missing€1,120.50',
    'May 2026€980.00',
    'April 2026No data',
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
    .getByRole('button', {name: 'Month by month'})
    .click();
  await expect(layer(page).getByRole('columnheader')).toHaveText(['Month', 'Spent', 'Income']);
  await expect(layer(page).getByRole('link')).toHaveCount(24);
  await page.keyboard.press('Escape');

  await bars(page, 'Twenty-six weeks').getByRole('button', {name: 'Week by week'}).click();
  await expect(layer(page).getByRole('columnheader')).toHaveText(['Week', 'Spent']);
});

test('counts are read with the figures beside them, and the line of steps stays in the plot', async ({
  page,
}) => {
  await openCatalogue(page, {sections: ['period-bars']});
  const part = bars(page, 'Counts with a line of steps');
  const chart = slider(part);
  await chart.press('Home');
  await expect(chart).toHaveAttribute(
    'aria-valuetext',
    'Week of 31 Aug, Sign-ups 18, Activated 9, Activated so far 9',
  );
  await expect(chart).toHaveAccessibleDescription('Week by week shows these figures in a table.');
  const steps = await boxOf(part.locator('[data-chart-steps]'));
  const plot = await boxOf(chart);
  expect(steps.y).toBeGreaterThanOrEqual(plot.y);
  expect(steps.y + steps.height).toBeLessThanOrEqual(plot.y + plot.height + 1);
  expect(steps.width).toBeGreaterThan(plot.width - 10);

  const axis = bars(page, 'Counts, all zero').locator('[data-chart-axis] > span');
  await expect(axis.filter({visible: true})).toHaveText(['0', '1', '2', '3']);
  await part.getByRole('button', {name: 'Week by week'}).click();
  await expect(layer(page).getByRole('row').nth(5)).toHaveText('28 Sep1,284840860');
});

const TABLES = {
  'usual names': ['Every state', 'Twelve months, money out and in'],
  'long names': [
    'Long names of months',
    'Long names with money out and in',
    'A year with missing days',
  ],
};

for (const width of [320, 390, 1280])
  for (const [kind, states] of Object.entries(TABLES))
    test(`at ${width}px a table with ${kind} has each name on one line inside its row, and rows of one height beside or above their figures, at usual and 150% text`, async ({
      page,
    }) => {
      await page.setViewportSize({width, height: 800});
      await openCatalogue(page, {sections: ['period-bars']});
      const table = layer(page).getByRole('table');
      for (const state of states) {
        await bars(page, state)
          .getByRole('button', {name: /^(Month by month|Year by year)$/})
          .click();
        await animationsSettled(layer(page));
        for (const at of [atUsualText, atLargeText])
          await at(page, async () => {
            const rows = await table
              .getByRole('row')
              .filter({has: page.getByRole('link')})
              .evaluateAll((all) =>
                all.map((row) => {
                  const [name, ...cells] = [...row.children].map((part) => {
                    const range = document.createRange();
                    range.selectNodeContents(part);
                    return range.getBoundingClientRect();
                  });
                  const box = row.getBoundingClientRect();
                  const line = parseFloat(getComputedStyle(row).lineHeight);
                  return {
                    size: parseFloat(getComputedStyle(row).fontSize),
                    height: Math.round(box.height),
                    isApart: cells.every(
                      (cell) => cell.left >= name.right || cell.top >= name.bottom - 1,
                    ),
                    isOnOneLine: name.height < 1.5 * line,
                    isBeside: cells.every((cell) => cell.top < name.bottom),
                    isInside:
                      name.left >= box.left - 1 &&
                      name.right <= box.right &&
                      name.bottom <= box.bottom,
                  };
                }),
              );
            expect(rows.length).toBeGreaterThan(2);
            const usual = {320: 13.872, 390: 15.36, 1280: 12.8}[width]!;
            expect(rows[0].size).toBeCloseTo(at === atUsualText ? usual : 1.5 * usual, 1);
            const heights = [true, false].map(
              (beside) =>
                new Set(rows.flatMap((row) => (row.isBeside === beside ? [row.height] : []))),
            );
            const allAbove = width === 1280 && at === atUsualText ? 0 : 1;
            expect(heights[0].size).toBeLessThanOrEqual(1);
            expect(heights[1].size).toBeLessThanOrEqual(allAbove);
            const whole = {isApart: true, isOnOneLine: true, isInside: true};
            expect(rows).toEqual(rows.map((row) => ({...row, size: rows[0].size, ...whole})));
          });
        await page.keyboard.press('Escape');
        await expect(layer(page)).toHaveCount(0);
      }
    });
