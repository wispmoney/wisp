import type {Page} from '@playwright/test';

import {lateSavingsHome} from '../../data/home-bank-data.data';
import {expect, home, settingsDialog, test} from '../../fixtures';
import {holdRequests} from '../../utils/api-mocks';
import {nextFrames} from '../../utils/bank-refresh';
import {runClock} from '../../utils/clock';
import {animationsSettled, boxOf, layoutShifts} from '../../utils/layout';
import {refocus} from '../../utils/saved-data';
import {countAfterToasts, toasts} from '../../utils/toasts';
import {shownPeriod, startMonthOn} from '../../utils/trends';

const OFFLINE = /^Offline\s· Connect to save$/;

function monthStart(page: Page) {
  const row = settingsDialog(page).root.getByRole('button', {name: /^Month start /});
  const sheet = page.getByRole('dialog', {name: 'Month start'});
  return {
    row,
    sheet,
    day: (name: string) => sheet.getByRole('radio', {name, exact: true}),
    save: sheet.getByRole('button', {name: /^(Save|Try again)$/}),
    submit: sheet.getByRole('button', {name: /^(Save|Saving…|Try again|Offline.+)$/}),
  };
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
  await expect(sheet).toContainText('1 – 31 Oct');
  await day('31st').click();
  await expect(sheet).toContainText('30 Sep – 30 Oct');
  await expect(sheet).toContainText('A shorter month starts on its last day.');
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

  await page.goto('/settings/profile');
  await expect(row).toContainText('25th');
});

for (const width of [320, 1440])
  test(`at ${width}px a save that fails or can't be sent keeps the old day, says why in the sheet and moves nothing`, async ({
    page,
    freshAccount: _account,
  }) => {
    await page.setViewportSize({width, height: 900});
    await page.goto('/settings/profile');
    const {row, sheet, day, save, submit} = monthStart(page);
    await row.click();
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
    const failure = "Couldn't save when your months start. Try again.";
    await expect(sheet.getByRole('alert').filter({hasText: /./})).toHaveText(failure);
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
  await page.goto('/settings/profile');
  const {row, sheet, day} = monthStart(page);
  await row.click();
  await day('8th').click();
  await animationsSettled(sheet);
  const first = day('1st');
  const fade = sheet.locator('[data-scroll-edge="under"][data-on]');
  const roomUnderFade = async () => {
    const [top, edge] = await Promise.all([boxOf(first), boxOf(fade)]);
    return top.y - edge.y - edge.height;
  };
  const bringUnderFade = () =>
    first.evaluate((element) => {
      let scroller = element.parentElement!;
      while (!/auto|scroll/.test(getComputedStyle(scroller).overflowY))
        scroller = scroller.parentElement!;
      scroller.scrollBy(
        0,
        element.getBoundingClientRect().top - scroller.getBoundingClientRect().top - 16,
      );
    });
  await bringUnderFade();
  await expect.poll(roomUnderFade).toBeCloseTo(-8, 0);
  await page.keyboard.press('ArrowUp');
  await expect(first).toBeFocused();
  await expect.poll(roomUnderFade).toBeGreaterThanOrEqual(4);

  await bringUnderFade();
  await expect.poll(roomUnderFade).toBeCloseTo(-8, 0);
  await page.keyboard.press('Space');
  await nextFrames(page);
  expect(await roomUnderFade()).toBeCloseTo(-8, 0);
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
    await page.goto('/settings/profile');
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
  await page.goto('/settings/profile');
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
  await expect(toasts(page)).toHaveText("Couldn't save when your months start. Try again.");
  expect(await countAfterToasts(page, toasts(page))).toBe(1);
  await expect(row).toContainText('1st');
});
