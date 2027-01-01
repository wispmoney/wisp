import {type Page, expect, test} from '@playwright/test';

import {countVisits} from './count-visits';

const MOMENTS = [
  'Play Bank sync again',
  'Play Statement files again',
  'Play the category change again',
  'Play the year again',
];

const watchMoments = (page: Page) =>
  page.addInitScript(() => {
    const runs: string[] = [];
    let before: string[] = [];
    const look = () => {
      const moving = [...document.querySelectorAll('figure')]
        .filter((figure) =>
          figure.getAnimations({subtree: true}).some((one) => one instanceof CSSAnimation),
        )
        .map((figure) => figure.querySelector('button')!.getAttribute('aria-label')!);
      if (moving.length > 1) runs.push(`at once: ${moving.join(', ')}`);
      runs.push(...moving.filter((one) => !before.includes(one)));
      before = moving;
      requestAnimationFrame(look);
    };
    requestAnimationFrame(look);
    addEventListener('animationcancel', () => runs.push('cut short'));
    Object.assign(window, {runs, isStill: () => before.length === 0});
  });
const runsOf = (page: Page) => page.evaluate(() => (window as unknown as {runs: string[]}).runs);
const expectStill = (page: Page) =>
  expect
    .poll(() => page.evaluate(() => (window as unknown as {isStill: () => boolean}).isStill()))
    .toBe(true);

test('the homepage goes from what Wisp does to the sign-up, with the two newest changes on it', async ({
  page,
}) => {
  await countVisits(page);
  await page.goto('/changelog');
  const newest = await page
    .getByRole('main')
    .getByRole('listitem')
    .evaluateAll((all) => all.slice(0, 2).map((change) => change.textContent));

  await page.goto('/');
  await expect(page.getByRole('main').getByRole('heading', {level: 2})).toHaveText([
    'Two ways to bring your money in.',
    'From the month to the payment.',
    'Wisp reads your accounts. Only you move money.',
    'Is my bank supported?',
    'Recent changes',
    'Pricing',
    'Questions',
    'See your money together.',
  ]);
  const changes = page.getByRole('region', {name: 'Recent changes'}).locator('ol > li');
  await expect(changes).toHaveText(newest);

  const question = page.locator('summary', {hasText: 'Can Wisp move my money?'});
  const answer = page.getByText("It can't make a payment or transfer money.");
  await expect(answer).toBeHidden();
  await question.press('Enter');
  await expect(answer).toBeVisible();
  await question.press('Enter');
  await expect(answer).toBeHidden();
});

test('a moment plays once when half of it is on screen, one at a time, and again on request', async ({
  page,
}) => {
  await watchMoments(page);
  await countVisits(page);
  await page.setViewportSize({width: 1440, height: 800});
  await page.goto('/');
  const moment = (name: string) =>
    page.locator('figure').filter({has: page.getByRole('button', {name})});
  const center = (name: string) =>
    moment(name).evaluate((figure) =>
      figure.scrollIntoView({block: 'center', behavior: 'instant'}),
    );
  await expect(moment(MOMENTS[0]!)).toBeVisible();
  expect(await runsOf(page)).toEqual([]);

  for (const [index, name] of MOMENTS.entries()) {
    await center(name);
    await expect.poll(() => runsOf(page)).toEqual(MOMENTS.slice(0, Math.max(index + 1, 2)));
  }
  await expectStill(page);
  await center(MOMENTS[0]!);
  await page.waitForTimeout(500);
  expect(await runsOf(page)).toEqual(MOMENTS);

  await page.getByRole('button', {name: MOMENTS[1]!}).press('Enter');
  await expect.poll(() => runsOf(page)).toEqual([...MOMENTS, MOMENTS[1]]);
  await expectStill(page);
  await expect(moment(MOMENTS[1]!).getByText('Little Owl Coffee').last()).toHaveCSS('opacity', '1');
});

test('a picture under half in view waits, and one taller than twice the window plays once it fills it', async ({
  page,
}) => {
  await watchMoments(page);
  await countVisits(page);
  await page.setViewportSize({width: 390, height: 800});
  await page.goto('/');
  const figure = page.locator('figure').first();
  const showFromTop = (seen: number) =>
    figure.evaluate((element, height) => {
      const {top} = element.getBoundingClientRect();
      scrollBy({top: top - innerHeight + height, behavior: 'instant'});
    }, seen);
  const {height} = (await figure.boundingBox())!;
  expect(height).toBeGreaterThan(320);
  await showFromTop(height * 0.45);
  await page.waitForTimeout(300);
  expect(await runsOf(page)).toEqual([]);

  await page.setViewportSize({width: 390, height: 160});
  await showFromTop(150);
  await page.waitForTimeout(300);
  expect(await runsOf(page)).toEqual([]);
  await showFromTop(160);
  await expect.poll(() => runsOf(page)).toEqual([MOMENTS[0]]);
});

test('the pictures of bank sync and statement files are equally high at every width', async ({
  page,
}) => {
  await countVisits(page);
  await page.goto('/');
  const pictures = page.getByRole('region', {name: 'Two ways'}).locator('figure');
  for (const width of [320, 390, 768, 1000, 1150, 1300, 1440])
    for (const text of ['100%', '150%']) {
      await page.setViewportSize({width, height: 800});
      await page.evaluate((size) => (document.documentElement.style.fontSize = size), text);
      const [sync, files] = await pictures.evaluateAll((all) =>
        all.map((one) => one.getBoundingClientRect().height),
      );
      expect(Math.abs(sync! - files!), `${width}px, ${text}`).toBeLessThan(1);
    }
});

test('no name or amount in a picture is cut on a phone', async ({page}) => {
  await countVisits(page);
  await page.emulateMedia({reducedMotion: 'reduce'});
  for (const width of [320, 390]) {
    await page.setViewportSize({width, height: 800});
    await page.goto('/');
    const cut = await page.locator('figure *').evaluateAll((all) =>
      all
        .filter((one) => getComputedStyle(one).textOverflow === 'ellipsis')
        .filter((one) => one.scrollWidth > one.clientWidth)
        .map((one) => one.textContent),
    );
    expect(cut, `${width}px`).toEqual([]);
  }
});

test('choosing a month shows its dates and total, and choosing it again shows the year', async ({
  page,
}) => {
  await countVisits(page);
  await page.goto('/');
  const figure = page
    .locator('figure')
    .filter({has: page.getByRole('button', {name: 'Play the year again'})});
  const chart = figure.getByRole('slider', {name: 'Spending by month'});
  const shown = async () => {
    const said = (await chart.getAttribute('aria-valuetext'))!;
    const [dates, total] = said.split(', spent ');
    await expect(figure).toContainText(dates!);
    await expect(figure.getByText(total!, {exact: true}).first()).toBeVisible();
    return {dates, total};
  };
  await chart.scrollIntoViewIfNeeded();
  await page.waitForLoadState('networkidle');
  const year = await shown();
  expect(year.dates).toMatch(/^\w+ \d{4} to \w+ \d{4}$/);

  const {width} = (await chart.boundingBox())!;
  const pressMonth = (index: number) =>
    chart.click({position: {x: (width * (index + 0.5)) / 12, y: 4}});
  await pressMonth(2);
  const third = await shown();
  expect(third.dates).toMatch(/^1 to (28|29|30|31) \w+ \d{4}$/);
  expect(third.total).not.toBe(year.total);
  await pressMonth(3);
  expect(await shown()).not.toEqual(third);
  await pressMonth(3);
  expect(await shown()).toEqual(year);

  await chart.press('Home');
  await chart.press('ArrowRight');
  await chart.press('ArrowRight');
  expect(await shown()).toEqual(third);
  await chart.press('Enter');
  expect(await shown()).toEqual(year);
  await chart.press('End');
  expect((await shown()).dates).toMatch(/^1 to/);
  await chart.press('Escape');
  expect(await shown()).toEqual(year);
});

test('the chosen month stands clear of the other names and of the focus outline', async ({
  page,
}) => {
  await countVisits(page);
  await page.emulateMedia({reducedMotion: 'reduce'});
  await page.goto('/');
  const chart = page.getByRole('slider', {name: 'Spending by month'});
  await chart.scrollIntoViewIfNeeded();
  await page.waitForLoadState('networkidle');
  for (const width of [320, 390, 1440])
    for (const text of ['100%', '150%']) {
      await page.setViewportSize({width, height: 800});
      await page.evaluate((size) => (document.documentElement.style.fontSize = size), text);
      await chart.press('Home');
      for (let month = 0; month < 12; month += 1) {
        const where = `${width}px, ${text}, month ${month + 1}`;
        await expect(chart, where).toHaveAttribute('aria-valuenow', `${month + 1}`);
        const names = () =>
          chart.evaluate((area) => {
            const bottom = area.getBoundingClientRect().bottom;
            return [...area.querySelectorAll('[data-chart-labels] > *, [data-chart-pin]')]
              .filter((name) => name.checkVisibility({visibilityProperty: true}))
              .map((name) => ({name, box: name.getBoundingClientRect()}))
              .sort((one, other) => one.box.left - other.box.left)
              .map(({name, box: {left, right, top}}, index, all) => ({
                text: name.textContent,
                isClear: top >= bottom && left >= (all[index - 1]?.box.right ?? 0),
                isChosen: name.matches('[data-chart-pin]'),
                right,
              }));
          });
        await expect
          .poll(async () => (await names()).filter(({isClear}) => !isClear), {message: where})
          .toEqual([]);
        const shown = await names();
        expect(shown.length, where).toBeGreaterThan(2);
        expect(
          shown.filter(({isChosen}) => isChosen),
          where,
        ).toHaveLength(1);
        await chart.press('ArrowRight');
      }
    }
});

test('without its script the year has its figures in a table', async ({browser, baseURL}) => {
  const page = await browser.newPage({javaScriptEnabled: false, baseURL});
  await page.goto('/');
  const table = page.getByRole('table', {name: 'Spending by month'});
  await expect(table.getByRole('columnheader')).toHaveText([
    'Month',
    'Housing and utilities',
    'Groceries',
    'Eating out',
    'Other',
    'Total',
  ]);
  const rows = await table
    .locator('tbody tr')
    .evaluateAll((all) => all.map((row) => [...row.children].map((cell) => cell.textContent!)));
  expect(rows).toHaveLength(12);
  const cents = (text: string) => Number(text.replace(/\D/g, ''));
  for (const [month, ...amounts] of rows) {
    expect(month).toMatch(/^[A-Z]\w+ \d{4}$/);
    const [total, ...parts] = amounts.map(cents).reverse();
    expect(
      parts.reduce((sum, part) => sum + part, 0),
      month,
    ).toBe(total);
  }
  const year = rows.reduce((sum, row) => sum + cents(row.at(-1)!), 0);
  const figure = page.locator('figure').filter({has: table});
  const shown = (await figure.locator('[data-year-chart]').innerText()).match(/€[\d,.]+/)![0];
  expect(year).toBe(cents(shown));
  await page.close();
});

test('with reduced motion every moment stands still on its result', async ({page}) => {
  await watchMoments(page);
  await countVisits(page);
  await page.emulateMedia({reducedMotion: 'reduce'});
  await page.goto('/');
  for (const figure of await page.locator('figure').all()) {
    await figure.scrollIntoViewIfNeeded();
    await expect(figure.getByRole('button')).toHaveCount(0);
    const hidden = await figure
      .locator('[data-arrives]')
      .evaluateAll((all) => all.filter((one) => getComputedStyle(one).opacity !== '1').length);
    expect(hidden).toBe(0);
  }
  expect(await runsOf(page)).toEqual([]);
});
