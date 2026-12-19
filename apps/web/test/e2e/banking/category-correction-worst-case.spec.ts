import type {Locator, Page} from '@playwright/test';
import type {TestBankDataRequest, TestBankDataResponse} from '@wisp/contracts';

import {expect, test} from '../../fixtures';
import {impactStep, openCorrection, otherPayment, swipe} from '../../utils/category-correction';
import {
  animationsSettled,
  boxOf,
  expectNoHorizontalOverflow,
  wheelIntoView,
} from '../../utils/layout';
import {pickTransactionCategory} from '../../utils/transaction-category';

type BankData = (data: TestBankDataRequest) => Promise<TestBankDataResponse>;

const LONG_NAME = 'Example Regional Department Store Terminal 202';
const isCut = (element: HTMLElement) =>
  element.scrollWidth > element.clientWidth || element.scrollHeight > element.clientHeight;
const withinItsRow = (element: HTMLElement) => {
  const box = element.getBoundingClientRect();
  const row = element.closest('li')!.getBoundingClientRect();
  return box.left >= row.left && box.right <= row.right;
};

async function openWorstCasePreview(page: Page, bankData: BankData, largeTextActionHeight: number) {
  const rows = Array.from({length: 100}, (_, index) => {
    const day = new Date(Date.UTC(2026, 8, 9) - index * 86_400_000).toISOString().slice(0, 10);
    if (index === 2) return otherPayment(day, 'SHOPPING', {description: LONG_NAME});
    if (index === 99)
      return otherPayment('2025-09-28', 'SHOPPING', {amount: '-98765432.00', currency: 'IDR'});
    return otherPayment(day, 'SHOPPING');
  });
  const opened = await openCorrection(page, bankData, rows);
  await pickTransactionCategory(page, 'Taxes and government');
  const step = impactStep(page, 'Move other matching payments to Taxes and government too?');
  await expect(
    step.getByRole('heading', {name: '100 other payments can follow:', exact: true}),
  ).toBeVisible();
  await expect(
    step.getByRole('checkbox', {name: 'Shopping to Taxes and government', exact: true}),
  ).toBeChecked();
  const move = step.getByRole('button', {
    name: 'Move all 100 to Taxes and government',
    exact: true,
  });
  await step.getByRole('button', {name: '100 Shopping payments', exact: true}).click();
  await animationsSettled(step);
  expect(await move.evaluate(isCut)).toBe(false);
  expect(await step.getByText('28 Sep 2025', {exact: true}).evaluate(isCut)).toBe(false);
  await page.addStyleTag({content: 'html { font-size: 150%; }'});
  const actionHeights = () =>
    Promise.all(
      [move, step.getByRole('button', {name: 'Just this one', exact: true})].map(
        async (button) => (await boxOf(button)).height,
      ),
    );
  await expect.poll(actionHeights).toEqual([largeTextActionHeight, largeTextActionHeight]);
  const longRow = step.getByRole('checkbox', {
    name: `${LONG_NAME}, 7 Sep 2026, -€12.00`,
    exact: true,
  });
  await longRow.uncheck();
  for (const label of [
    step.getByRole('listitem').getByText('Taxes and government', {exact: true}).first(),
    step.getByText(/IDR/).first(),
  ]) {
    expect(await label.evaluate(isCut)).toBe(false);
    expect(await label.evaluate(withinItsRow)).toBe(true);
  }
  await page.addStyleTag({content: 'html { font-size: 100%; }'});
  await longRow.check();
  expect(await step.getByText(LONG_NAME, {exact: true}).evaluate(isCut)).toBe(false);
  await expectNoHorizontalOverflow(page);
  return {
    ...opened,
    step,
    move,
    headingTop: (await boxOf(step.getByRole('heading', {level: 2}))).y,
  };
}

async function expectActionsInReachAndMoveAll(page: Page, step: Locator, move: Locator) {
  for (const button of [
    step.getByRole('button', {name: 'Cancel', exact: true}),
    step.getByRole('button', {name: 'Just this one', exact: true}),
    move,
  ]) {
    const box = await boxOf(button);
    expect(box.y + box.height).toBeLessThanOrEqual(page.viewportSize()!.height);
  }
  const box = await boxOf(move);
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await expect(step).toBeHidden();
}

type Area = {x: number; y: number; width: number; height: number};

async function wheelDown(page: Page, area: Area) {
  await page.mouse.move(area.x + area.width / 2, area.y + area.height / 2);
  await page.mouse.wheel(0, 4000);
}

async function scrollUnderFinger(page: Page, area: Area, browserName: string) {
  // Playwright: only Chromium's DevTools protocol can send touches.
  if (browserName !== 'chromium') return wheelDown(page, area);
  await swipe(page, area.x + area.width / 2, area.y + area.height - 20, area.y + 20);
}

test('on a desktop, a long worst-case preview names its category in full, scrolls in place, and keeps its actions in reach', async ({
  page,
  bankData,
}) => {
  test.slow();
  await page.setViewportSize({width: 1440, height: 900});
  const {id, others, writes, step, move, headingTop} = await openWorstCasePreview(
    page,
    bankData,
    48,
  );
  const list = step.getByTestId('category-impact-body');
  const listViewport = list.locator('> [data-radix-scroll-area-viewport]');
  await wheelDown(page, await boxOf(listViewport));
  await expect
    .poll(() => listViewport.evaluate((element) => element.scrollTop))
    .toBeGreaterThan(100);
  expect((await boxOf(step.getByRole('heading', {level: 2}))).y).toBe(headingTop);

  await page.setViewportSize({width: 1440, height: 320});
  const outer = step.getByTestId('category-impact-step');
  const whole = outer.locator('> [data-radix-scroll-area-viewport]');
  await expect(outer.locator('> [data-orientation="vertical"]')).toBeVisible();
  await step.getByRole('heading', {level: 2}).hover();
  await page.mouse.wheel(0, 1000);
  await expect.poll(() => whole.evaluate((element) => element.scrollTop)).toBeGreaterThan(0);
  expect((await boxOf(list)).height).toBeGreaterThanOrEqual(112);
  await wheelIntoView(page, list);
  expect(
    await list.locator('> [data-orientation="vertical"] > div').evaluate((thumb) => {
      const box = thumb.getBoundingClientRect();
      const hit = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2);
      return !!hit && thumb.contains(hit);
    }),
  ).toBe(true);
  await expectActionsInReachAndMoveAll(page, step, move);
  expect(writes).toEqual([{id, category: 'TAXES_AND_GOVERNMENT', applyToTransactionIds: others}]);
});

test('on a phone, a long worst-case preview names its category in full, scrolls natively under a finger, and keeps its actions in reach', async ({
  page,
  bankData,
  browserName,
}) => {
  test.slow();
  await page.setViewportSize({width: 320, height: 640});
  const {id, others, writes, step, move, headingTop} = await openWorstCasePreview(
    page,
    bankData,
    72,
  );
  const list = step.getByTestId('category-impact-body');
  await scrollUnderFinger(page, await boxOf(list), browserName);
  await expect.poll(() => list.evaluate((element) => element.scrollTop)).toBeGreaterThan(100);
  expect((await boxOf(step.getByRole('heading', {level: 2}))).y).toBe(headingTop);

  const native = {overflowY: 'auto', appBar: false};
  const scrollers = () =>
    Promise.all(
      [step.getByTestId('category-impact-step'), list].map((scroller) =>
        scroller.evaluate((element) => ({
          overflowY: getComputedStyle(element).overflowY,
          appBar: !!element.querySelector(':scope > [data-orientation="vertical"]'),
        })),
      ),
    );
  expect(await scrollers()).toEqual([native, native]);
  await page.setViewportSize({width: 900, height: 640});
  expect(await scrollers()).toEqual([native, native]);
  await page.setViewportSize({width: 667, height: 300});
  await expectActionsInReachAndMoveAll(page, step, move);
  expect(writes).toEqual([{id, category: 'TAXES_AND_GOVERNMENT', applyToTransactionIds: others}]);
});
