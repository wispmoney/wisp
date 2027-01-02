import {type Page, expect, test} from '@playwright/test';

import {countVisits} from './count-visits';
import {atUsualAndLargeText} from './screens';

const GRAPHICS = [
  /^CARD 4471 LIDL 1043 18:52 becomes Lidl, Groceries, €34\.72\./,
  /^By 18 January, €2,154\.99 is spent this month, €108\.78 more than usual\./,
  /^Bills due in the next 30 days: about €1,378\./,
  /^You ask: Why am I spending more this month\?/,
  /^Payments travel from a bank to Wisp: Lidl/,
  /^Wisp reads a bank statement and finds its payments: Lidl/,
];

const CUT_LIKE_THE_APP = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

function textsInTheWay() {
  return [...document.querySelectorAll('figure > [role=img]')].flatMap((graphic) => {
    const tilted = [...graphic.querySelectorAll<HTMLElement>('*')].filter(
      (one) => getComputedStyle(one).rotate !== 'none',
    );
    for (const one of tilted) one.style.rotate = 'none';
    const texts = [...graphic.querySelectorAll('*')]
      .filter(
        (one) =>
          one.checkVisibility() &&
          [...one.childNodes].some(
            (node) => node.nodeType === Node.TEXT_NODE && node.textContent?.trim(),
          ),
      )
      .map((one) => {
        const range = document.createRange();
        range.selectNodeContents(one);
        const text = range.getBoundingClientRect();
        const box = one.getBoundingClientRect();
        const isCut = getComputedStyle(one).overflowX !== 'visible';
        return {
          one,
          left: text.left,
          right: isCut ? Math.min(text.right, box.right) : text.right,
          top: text.top,
          bottom: text.bottom,
        };
      });
    for (const one of tilted) one.style.rotate = '';
    return texts.flatMap((left, index) =>
      texts
        .slice(index + 1)
        .filter(
          (right) =>
            !left.one.contains(right.one) &&
            Math.min(left.right, right.right) - Math.max(left.left, right.left) > 0.5 &&
            Math.min(left.bottom, right.bottom) - Math.max(left.top, right.top) > 3,
        )
        .map((right) => `${left.one.textContent} | ${right.one.textContent}`),
    );
  });
}

type Run = {graphic: number; seconds: number};
const watchGraphics = (page: Page) =>
  page.addInitScript(() => {
    const runs: {graphic: number; seconds: number}[] = [];
    let before: number[] = [];
    const look = () => {
      const moving = [...document.querySelectorAll('figure')].flatMap((figure, graphic) => {
        const ends = figure
          .getAnimations({subtree: true})
          .filter((one) => one instanceof CSSAnimation)
          .map((one) => Number(one.effect!.getComputedTiming().endTime));
        return ends.length > 0 ? [{graphic, seconds: Math.max(...ends) / 1000}] : [];
      });
      runs.push(...moving.filter(({graphic}) => !before.includes(graphic)));
      before = moving.map(({graphic}) => graphic);
      requestAnimationFrame(look);
    };
    requestAnimationFrame(look);
    Object.assign(window, {runs});
  });
const runsOf = (page: Page) => page.evaluate(() => (window as unknown as {runs: Run[]}).runs);
const playedOn = async (page: Page) => (await runsOf(page)).map(({graphic}) => graphic).sort();

const waysIn = (page: Page) =>
  ['See where your money goes.', 'See your money together.'].map((name) =>
    page
      .getByRole('region', {name, exact: true})
      .getByText(/^(Sign up free|Opening soon|Try the demo)$/)
      .locator('xpath=ancestor-or-self::*[self::a or self::button]'),
  );

test('the homepage goes from what Wisp does to the sign-up, with the demo beside it where there is one', async ({
  page,
}, {project}) => {
  await countVisits(page);
  await page.goto('/');
  const main = page.getByRole('main');
  await expect(main.getByRole('heading', {level: 2})).toHaveText([
    'Every payment, sorted.',
    'More than usual, or less?',
    "Know what's due next.",
    'Ask your AI about your money.',
    'All your banks in one place.',
    'Wisp reads your accounts. Only you move money.',
    'Pricing',
    'Questions',
    'See your money together.',
  ]);
  const graphics = main.locator('figure > [role=img]');
  await expect(graphics).toHaveCount(GRAPHICS.length);
  for (const [index, says] of GRAPHICS.entries())
    await expect(graphics.nth(index)).toHaveAccessibleName(says);

  const question = page.locator('summary', {hasText: 'Can I take my data with me?'});
  const answer = page.getByText('In Settings, open Your data and choose Export all data.');
  await expect(answer).toBeHidden();
  await question.press('Enter');
  await expect(answer).toBeVisible();
  await question.press('Enter');
  await expect(answer).toBeHidden();

  const offered = project.name === 'open' ? ['Sign up free', 'Try the demo'] : ['Opening soon'];
  for (const buttons of waysIn(page)) await expect(buttons).toHaveText(offered);
});

test('a graphic plays once, in about a second, when half of it is on screen', async ({page}) => {
  await watchGraphics(page);
  await countVisits(page);
  await page.setViewportSize({width: 390, height: 800});
  await page.goto('/');
  const graphics = page.locator('figure');
  const showFromTop = (index: number, share: number) =>
    graphics.nth(index).evaluate((figure, seen) => {
      const {top, height} = figure.getBoundingClientRect();
      scrollBy({top: top - innerHeight + height * seen, behavior: 'instant'});
    }, share);

  for (const index of GRAPHICS.keys()) {
    const earlier = [...GRAPHICS.keys()].slice(0, index);
    await showFromTop(index, 0.45);
    await page.waitForTimeout(200);
    expect(await playedOn(page)).toEqual(earlier);
    await showFromTop(index, 0.55);
    await expect.poll(() => playedOn(page)).toEqual([...earlier, index]);
  }
  for (const {graphic, seconds} of await runsOf(page)) {
    expect(seconds, `graphic ${graphic}`).toBeGreaterThanOrEqual(1);
    expect(seconds, `graphic ${graphic}`).toBeLessThanOrEqual(1.5);
  }
  await showFromTop(0, 1);
  await page.waitForTimeout(300);
  expect(await playedOn(page)).toEqual([...GRAPHICS.keys()]);
});

test('a graphic higher than the window plays once it fills it', async ({page}) => {
  await watchGraphics(page);
  await countVisits(page);
  await page.setViewportSize({width: 390, height: 160});
  await page.goto('/');
  const show = (seen: number) =>
    page
      .locator('figure')
      .first()
      .evaluate((figure, height) => {
        scrollBy({
          top: figure.getBoundingClientRect().top - innerHeight + height,
          behavior: 'instant',
        });
      }, seen);
  await show(150);
  await page.waitForTimeout(300);
  expect(await runsOf(page)).toEqual([]);
  await show(160);
  await expect.poll(() => playedOn(page)).toEqual([0]);
});

for (const {name, options} of [
  {name: 'with reduced motion', options: {reducedMotion: 'reduce'}},
  {name: 'without a script', options: {javaScriptEnabled: false}},
] as const)
  test(`${name} every graphic stands in its last frame, with its logos`, async ({
    browser,
    baseURL,
  }) => {
    const page = await browser.newPage({...options, baseURL});
    await page.goto('/');
    for (const graphic of await page.locator('figure').all()) {
      await graphic.scrollIntoViewIfNeeded();
      const parts = graphic.locator('[data-arrives], [data-chart-known], [data-chart-unfinished]');
      const unfinished = await parts.evaluateAll((all) =>
        all
          .filter((one) => getComputedStyle(one).opacity !== '1' || one.getAnimations().length > 0)
          .map((one) => one.textContent),
      );
      expect(unfinished).toEqual([]);
      const logos = graphic.locator('img:visible');
      await expect
        .poll(() =>
          logos.evaluateAll((all) =>
            all.every((one) => (one as HTMLImageElement).naturalWidth > 0),
          ),
        )
        .toBe(true);
    }
    await page.close();
  });

test('the amount above usual is the same in the month, its table and the answer', async ({
  page,
}) => {
  await countVisits(page);
  await page.goto('/');
  const month = page.getByRole('region', {name: 'More than usual, or less?'});
  const answer = page.getByRole('region', {name: 'Ask your AI about your money.'});
  const [, above] = (await month.innerText()).match(/(€[\d,.]+) more than usual/)!;
  await expect(answer).toContainText(`You're ${above} above your usual by 18 January.`);
  const [, eatingOut] = (await month.innerText()).match(/Eating out is (€[\d,.]+) above usual/)!;
  await expect(answer).toContainText(`${eatingOut} more`);
  const [, dearer] = (await month.innerText()).match(/Netflix went up (€[\d,.]+)/)!;
  await expect(answer).toContainText(`${dearer} more`);

  const rows = month.getByRole('table', {name: 'Spending this month'}).locator('tbody tr');
  await expect(rows).toHaveCount(31);
  const [day, spent, usual] = await rows.nth(17).locator('th, td').allTextContents();
  expect(day).toBe('18 January');
  const cents = (amount: string) => Number(amount.replace(/\D/g, ''));
  expect(cents(spent!) - cents(usual!)).toBe(cents(above!));
  await expect(rows.nth(18)).toHaveText(/^19 January€[\d,.]+$/);
});

test('the ways in stand centred and equally high, as the pictures of bank sync and statement files do, no text in a graphic is cut or runs into another, and the page never scrolls sideways', async ({
  page,
}) => {
  await countVisits(page);
  await page.emulateMedia({reducedMotion: 'reduce'});
  await page.goto('/');
  const ways = page.getByRole('region', {name: 'All your banks'}).locator('figure');
  for await (const screen of atUsualAndLargeText(page, [320, 390, 1000, 1440])) {
    const [sync, files] = await ways.evaluateAll((all) =>
      all.map((one) => one.getBoundingClientRect().height),
    );
    expect(Math.abs(sync! - files!), screen).toBeLessThan(1);
    for (const buttons of waysIn(page)) {
      const boxes = await buttons.evaluateAll((all) =>
        all.map((one) => one.getBoundingClientRect().toJSON() as DOMRect),
      );
      const heights = boxes.map(({height}) => height);
      expect(Math.max(...heights) - Math.min(...heights), screen).toBeLessThanOrEqual(1);
      const left = Math.min(...boxes.map((box) => box.left));
      const right = Math.max(...boxes.map((box) => box.right));
      const middle = await page.evaluate(() => document.documentElement.clientWidth / 2);
      expect(Math.abs((left + right) / 2 - middle), screen).toBeLessThan(1);
    }
    const sideways = () => document.documentElement.scrollWidth - innerWidth;
    expect(await page.evaluate(sideways), screen).toBeLessThanOrEqual(0);
    const cut = await page.locator('figure [role=img] *').evaluateAll((all) =>
      all
        .filter((one) => getComputedStyle(one).overflowX !== 'visible')
        .filter((one) => one.textContent && one.scrollWidth > one.clientWidth)
        .map((one) => one.textContent),
    );
    expect(
      cut.filter((text) => !CUT_LIKE_THE_APP.includes(text)),
      screen,
    ).toEqual([]);
    expect(await page.evaluate(textsInTheWay), screen).toEqual([]);
  }
});
