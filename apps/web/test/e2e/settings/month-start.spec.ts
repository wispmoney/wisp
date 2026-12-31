import type {Page} from '@playwright/test';

import {lateSavingsHome} from '../../data/home-bank-data.data';
import {expect, home, monthStart, test} from '../../fixtures';
import {holdRequests} from '../../utils/api-mocks';
import {nextFrames} from '../../utils/bank-refresh';
import {runClock} from '../../utils/clock';
import {animationsSettled, atLargeText, boxOf, layoutShifts} from '../../utils/layout';
import {refocus} from '../../utils/saved-data';
import {countAfterToasts, swipeToastAway, toasts} from '../../utils/toasts';
import {shownPeriod, startMonthOn} from '../../utils/trends';

const SAVE_FAILED = "Couldn't save when your months start. Try again.";
const OFFLINE = /^Offline\s· Connect to save$/;

async function openWithMessage(page: Page) {
  const {row, sheet, day, save} = monthStart(page);
  const release = await holdRequests(page, '**/accounts/me', {
    method: 'PATCH',
    then: (route) => route.fulfill({status: 500}),
  });
  try {
    await row.click();
    await day('10th').click();
    await save.click();
    await page.keyboard.press('Escape');
    await expect(sheet).toBeHidden();
  } finally {
    release();
  }
  await expect(toasts(page)).toContainText(SAVE_FAILED);
  await row.click();
  await expect(sheet).toBeVisible();
  await page.unroute('**/accounts/me');
}

test.beforeEach(async ({page}) => {
  await page.clock.install({time: new Date('2026-10-20T12:00:00.000Z')});
});

test('a chosen day shows the month it makes, and Home and Trends then count that month', async ({
  page,
  bankData,
}) => {
  for (const bank of lateSavingsHome()) await bankData(bank);
  await page.goto('/');
  await expect(home(page).periodButton).toHaveText('October 2026');
  await page.getByRole('link', {name: 'Settings'}).click();
  const {row, sheet, day, save} = monthStart(page);
  await expect(row).toContainText('1st');
  await row.click();
  await expect(day('1st')).toBeChecked();
  await expect(sheet).toHaveAccessibleDescription(
    'Months of spending and income run from this day.',
  );
  await expect(sheet).toContainText('1 – 31 Oct');
  await animationsSettled(sheet);
  const saveBefore = await boxOf(save);
  await day('31st').click();
  await expect(sheet).toContainText('30 Sep – 30 Oct');
  await expect(sheet).toContainText('A shorter month starts on its last day.');
  expect(layoutShifts(saveBefore, await boxOf(save))).toEqual([]);
  await day('25th').click();
  await expect(sheet).toContainText('25 Sep – 24 Oct');
  await expect(sheet).not.toContainText('A shorter month');
  await save.click();
  await expect(sheet).toBeHidden();
  await expect(row).toContainText('25th');
  await expect(row).toBeFocused();

  await page.getByRole('link', {name: 'Home', exact: true}).first().click();
  await expect(home(page).periodButton).toHaveText('25 Sep – 24 Oct');
  await page.getByRole('link', {name: 'Trends', exact: true}).first().click();
  await expect(shownPeriod(page, '25 Sep – 24 Oct')).toBeVisible();

  await page.goto('/settings/preferences');
  await expect(row).toContainText('25th');
});

for (const {width, height} of [
  {width: 320, height: 844},
  {width: 1440, height: 900},
])
  test(`at ${width}px a save that fails or can't be sent keeps the old day, says why in the sheet and moves nothing`, async ({
    page,
    freshAccount: _account,
  }) => {
    await page.setViewportSize({width, height});
    await page.goto('/settings/preferences');
    const {row, sheet, day, save, submit} = monthStart(page);
    await row.click();
    await atLargeText(page, async () => {
      await animationsSettled(sheet);
      const large = await boxOf(sheet);
      await day('31st').click();
      expect(layoutShifts(large, await boxOf(sheet))).toEqual([]);
      await expect(save).toBeInViewport({ratio: 1});
    });
    await day('10th').click();
    await animationsSettled(sheet);
    const places = async () => ({
      sheet: await boxOf(sheet),
      day: await boxOf(day('10th')),
      button: await boxOf(submit),
    });
    const before = await places();
    const still = async () => expect(layoutShifts(before, await places())).toEqual([]);
    const release = await holdRequests(page, '**/accounts/me', {
      method: 'PATCH',
      then: (route) => route.fulfill({status: 500}),
    });
    try {
      await save.click();
      await expect(sheet.getByRole('button', {name: 'Saving…'})).toBeVisible();
      await still();
    } finally {
      release();
    }
    await expect(sheet.getByRole('alert').filter({hasText: /./})).toHaveText(SAVE_FAILED);
    await expect(save).toHaveAccessibleName('Try again');
    await still();
    expect(await countAfterToasts(page, toasts(page))).toBe(0);

    await page.context().setOffline(true);
    await expect(submit).toHaveAccessibleName(OFFLINE);
    await expect(submit).toBeDisabled();
    await still();
    await page.keyboard.press('Escape');
    await expect(sheet).toBeHidden();
    await expect(row).toContainText('1st');
  });

test('on a short phone an arrow key brings a day clear of the fade, and a key that leaves the focus where it is scrolls nothing', async ({
  page,
  freshAccount: _account,
}) => {
  await page.setViewportSize({width: 390, height: 420});
  await page.goto('/settings/preferences');
  const {row, sheet, day} = monthStart(page);
  await row.click();
  await day('8th').click();
  await animationsSettled(sheet);
  const first = day('1st');
  const fade = sheet.locator('[data-edge-fade="top"][data-on]');
  const roomUnderFade = async () => {
    const [top, edge] = await Promise.all([boxOf(first), boxOf(fade)]);
    return top.y - edge.y - edge.height;
  };
  const bringUnderFade = () =>
    first.evaluate((element) => {
      let scroller = element.parentElement!;
      while (!/auto|scroll/.test(getComputedStyle(scroller).overflowY))
        scroller = scroller.parentElement!;
      const strip = scroller.parentElement!.querySelector('[data-edge-fade="top"]')!;
      const placeInView = () =>
        element.getBoundingClientRect().top - strip.getBoundingClientRect().top;
      // Safari: scrolls to whole pixels only and cuts off the rest, so the day has to stand on one.
      const place = scroller.scrollTop + placeInView();
      const {paddingTop} = getComputedStyle(scroller);
      scroller.style.paddingTop = `${parseFloat(paddingTop) + Math.ceil(place) - place}px`;
      scroller.scrollBy(0, placeInView() - 16);
    });
  await bringUnderFade();
  await expect.poll(roomUnderFade).toBeCloseTo(-8, 1);
  await page.keyboard.press('ArrowUp');
  await expect(first).toBeFocused();
  await expect.poll(roomUnderFade).toBeCloseTo(4, 1);

  await bringUnderFade();
  await expect.poll(roomUnderFade).toBeCloseTo(-8, 1);
  await page.keyboard.press('Space');
  await nextFrames(page);
  expect(await roomUnderFade()).toBeCloseTo(-8, 1);
});

test('a day chosen on another device reaches the open Home with its figures, and the old name never stands over them', async ({
  page,
  bankData,
}) => {
  await bankData(lateSavingsHome()[0]);
  await page.goto('/');
  const {periodButton, figure} = home(page);
  await expect(periodButton).toHaveText('October 2026');
  const october = await figure.innerText();
  await startMonthOn(page, 5);
  const release = await holdRequests(page, '**/accounts/me');
  try {
    await runClock(page, 31_000);
    await expect.poll(() => release.held.length).toBeGreaterThan(0);
    await expect(periodButton).toHaveText('October 2026');
    await expect(figure).toHaveText(october);
  } finally {
    release();
  }
  await expect(periodButton).toHaveText('5 Oct – 4 Nov');
  await expect(figure).not.toHaveText(october);

  await startMonthOn(page, 10);
  await refocus(page);
  await expect(periodButton).toHaveText('10 Oct – 9 Nov');
});

for (const height of [720, 650])
  test(`in a window 1280 by ${height} the sheet shows every day, the line and Save`, async ({
    page,
    freshAccount: _account,
  }) => {
    await page.setViewportSize({width: 1280, height});
    await page.goto('/settings/preferences');
    const {row, sheet, day, save} = monthStart(page);
    await row.click();
    await expect(sheet).toHaveAttribute('data-layer', 'dialog');
    await animationsSettled(sheet);
    for (const part of [
      day('1st'),
      day('31st'),
      sheet.getByText('Months of spending and income run from this day.'),
      save,
    ])
      await expect(part).toBeInViewport({ratio: 1});
  });

test('a save that fails after its sheet closed is said once, as a message', async ({
  page,
  freshAccount: _account,
}) => {
  await page.goto('/settings/preferences');
  const {row, sheet, day, save} = monthStart(page);
  await row.click();
  await day('10th').click();
  const release = await holdRequests(page, '**/accounts/me', {
    method: 'PATCH',
    then: (route) => route.fulfill({status: 500}),
  });
  try {
    await save.click();
    await page.keyboard.press('Escape');
    await expect(sheet).toBeHidden();
    await expect(row).toContainText('Saving…');
    await expect(row).toHaveAttribute('aria-disabled', 'true');
  } finally {
    release();
  }
  await expect(toasts(page)).toHaveText(SAVE_FAILED);
  expect(await countAfterToasts(page, toasts(page))).toBe(1);
  await expect(row).toContainText('1st');
});

test('a message over the sheet closes by keyboard and leaves the sheet open, with the focus where it was', async ({
  page,
  freshAccount: _account,
}) => {
  await page.goto('/settings/preferences');
  const {sheet, save} = monthStart(page);
  const closeMessage = async (key: string) => {
    await save.focus();
    await page.keyboard.press('F6');
    await page.keyboard.press('Tab');
    await page.keyboard.press('Tab');
    await expect(toasts(page).getByRole('button', {name: 'Close'})).toBeFocused();
    await page.keyboard.press(key);
    await expect(toasts(page)).toBeHidden();
    await expect(sheet).toBeVisible();
    await expect(save).toBeFocused();
  };
  await openWithMessage(page);
  await closeMessage('Escape');

  await page.keyboard.press('Escape');
  await expect(sheet).toBeHidden();
  await openWithMessage(page);
  await closeMessage('Enter');
});

test.describe('on a touch phone', () => {
  test.use({viewport: {width: 390, height: 844}, hasTouch: true, isMobile: true});

  test('after a message is swiped away over the sheet, the sheet still saves the day chosen since', async ({
    page,
    browserName,
    freshAccount: _account,
  }) => {
    test.skip(browserName !== 'chromium', "needs Chromium's touch input");
    await page.goto('/settings/preferences');
    const {row, sheet, day, save} = monthStart(page);
    await openWithMessage(page);
    await swipeToastAway(page);
    await expect(sheet).toBeVisible();

    await day('25th').tap();
    await save.tap();
    await expect(sheet).toBeHidden();
    await expect(row).toContainText('25th');
  });

  test('a save keeps running when its sheet is left, and the row waits for it', async ({
    page,
    freshAccount: _account,
  }) => {
    await page.goto('/settings/preferences');
    const {row, sheet, day, save} = monthStart(page);
    expect((await boxOf(row)).height).toBeGreaterThanOrEqual(44);
    await row.tap();
    await day('10th').tap();
    expect((await boxOf(save)).height).toBeGreaterThanOrEqual(44);
    const release = await holdRequests(page, '**/accounts/me', {method: 'PATCH'});
    try {
      await save.tap();
      await sheet.getByRole('button', {name: 'Close', exact: true}).first().tap();
      await expect(sheet).toBeHidden();
      await expect(row).toContainText('Saving…');
    } finally {
      release();
    }
    await expect(row).toContainText('10th');
    await expect(row).toBeFocused();
  });
});
