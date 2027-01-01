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

  const question = page.getByText('Can Wisp move my money?');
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

test('with reduced motion every moment stands still on its result', async ({page}) => {
  await watchMoments(page);
  await countVisits(page);
  await page.emulateMedia({reducedMotion: 'reduce'});
  await page.goto('/');
  for (const figure of await page.locator('figure').all()) {
    await figure.scrollIntoViewIfNeeded();
    await expect(figure.getByRole('button')).toHaveCount(0);
    await expect(figure.getByRole('img')).toHaveAccessibleName(/€/);
    const hidden = await figure
      .locator('[data-arrives]')
      .evaluateAll((all) => all.filter((one) => getComputedStyle(one).opacity !== '1').length);
    expect(hidden).toBe(0);
  }
  expect(await runsOf(page)).toEqual([]);
});
