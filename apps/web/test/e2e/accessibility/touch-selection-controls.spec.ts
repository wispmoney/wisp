import type {Locator, Page} from '@playwright/test';
import type {TestBankDataRequest, TestBankDataResponse} from '@wisp/contracts';

import {cashFlowBankData} from '../../data/home-bank-data.data';
import {expect, filterPanel, settingsDialog, test, verifyEmailForm} from '../../fixtures';
import {fulfillError, holdRequests} from '../../utils/api-mocks';
import {
  animationsSettled,
  boxOf,
  dragFingerDown,
  expectNoHorizontalOverflow,
} from '../../utils/layout';
import {openInsights, shownPeriod} from '../../utils/trends';

test.use({
  viewport: {width: 320, height: 850},
  isMobile: true,
  hasTouch: true,
  timezoneId: 'Europe/Amsterdam',
});

test.beforeEach(async ({page}) => {
  await page.addInitScript(() => {
    const pulses: number[] = [];
    Object.assign(window, {selectionHaptics: pulses});
    Object.defineProperty(navigator, 'vibrate', {
      configurable: true,
      value: (duration: number) => {
        pulses.push(duration);
        return true;
      },
    });
  });
  await page.clock.setFixedTime(new Date('2026-10-15T12:00:00Z'));
});

function addPurchase(bankData: (data: TestBankDataRequest) => Promise<TestBankDataResponse>) {
  return bankData({
    accounts: [
      {
        transactions: [
          {
            amount: '-10.00',
            bookingDate: '2026-10-05',
            description: 'Example purchase',
            category: 'SHOPPING',
            categoryStatus: 'COMPLETED',
            categorySource: 'MANUAL',
          },
        ],
      },
    ],
  });
}

async function openExpirationSelect(page: Page) {
  await page.goto('/settings/integrations');
  await page.getByRole('button', {name: 'New token', exact: true}).click();
  const select = settingsDialog(page).root.getByRole('combobox', {name: 'Expiration'});
  await expect(select).toHaveText('90 days');
  return select;
}

const expirationOption = (page: Page, name: string) =>
  page.viewportSize()!.width < 768
    ? page.getByRole('dialog', {name: 'Expiration'}).getByRole('radio', {name, exact: true})
    : page.getByRole('option', {name, exact: true});

const roomToSpare = (date: Locator) =>
  date.evaluate((input: HTMLInputElement) => {
    const probe = input.cloneNode() as HTMLInputElement;
    probe.style.cssText = 'position: absolute; width: max-content; min-width: 0; flex: none';
    input.parentElement!.append(probe);
    const needed = probe.offsetWidth;
    probe.remove();
    return input.offsetWidth - needed;
  });

test('touch date selection offers finger-sized ranges, and From and To under each other with whole dates on a narrow phone, side by side at 390px', async ({
  page,
  bankData,
}) => {
  await addPurchase(bankData);
  await page.goto('/transactions');
  const filters = filterPanel(page);
  const sheet = await filters.open('Dates');
  const ranges = sheet.locator('[aria-pressed]').filter({hasText: /\S/});
  await expect(ranges).toHaveCount(9);
  await animationsSettled(sheet);
  for (const range of await ranges.all())
    expect((await boxOf(range)).height).toBeGreaterThanOrEqual(44);
  const box = await boxOf(sheet);
  expect(box.y).toBeGreaterThanOrEqual(0);
  expect(box.y + box.height).toBeLessThanOrEqual(page.viewportSize()!.height);
  const dates = ['From', 'To'].map((name) => sheet.getByLabel(name, {exact: true}));
  const dateBoxes = async () => {
    for (const date of dates) expect(await roomToSpare(date)).toBeGreaterThanOrEqual(0);
    const [from, to] = await Promise.all(dates.map((date) => boxOf(date)));
    const layer = await boxOf(sheet);
    expect(from.height).toBeGreaterThanOrEqual(44);
    expect(to.x + to.width).toBeLessThanOrEqual(layer.x + layer.width);
    await expectNoHorizontalOverflow(page);
    return {from, to};
  };
  const narrow = await dateBoxes();
  expect(narrow.to.y).toBeGreaterThan(narrow.from.y + narrow.from.height);
  expect(narrow.to.x).toBe(narrow.from.x);
  await page.setViewportSize({width: 390, height: 850});
  const usual = await dateBoxes();
  expect(Math.abs(usual.from.y - usual.to.y)).toBeLessThan(1);
  expect(usual.from.x + usual.from.width).toBeLessThanOrEqual(usual.to.x);
  await page.setViewportSize({width: 320, height: 850});
  const thisMonth = filters.choice('This month');
  await thisMonth.tap();
  await expect(thisMonth).toHaveAttribute('aria-pressed', 'true');
  await filters.close();
  await expect(page).toHaveURL(/[?&]date=/);
  expect(await page.evaluate(() => Reflect.get(window, 'selectionHaptics') as number[])).toEqual([
    8,
  ]);
});

for (const {width, triggerHeight} of [
  {width: 320, triggerHeight: 44},
  {width: 820, triggerHeight: 0},
]) {
  test(`touch selection presents finger-sized options at ${width}px`, async ({
    page,
    freshAccount: _account,
  }) => {
    await page.setViewportSize({width, height: 850});
    const trigger = await openExpirationSelect(page);
    // Browsers: mid-animation, a dialog's boxes carry rounding from its moving transform.
    await animationsSettled(page.getByRole('dialog'));
    expect((await boxOf(trigger)).height).toBeGreaterThanOrEqual(triggerHeight);
    await trigger.tap();
    const option = expirationOption(page, '1 year');
    await expect(option).toBeVisible();
    await expect.poll(async () => (await boxOf(option)).height).toBeGreaterThanOrEqual(44);
    await option.tap();
    await expect(trigger).toHaveText('1 year');
    await trigger.tap();
    await option.tap();
    await expect(option).toBeHidden();
    expect(await page.evaluate(() => Reflect.get(window, 'selectionHaptics') as number[])).toEqual([
      8,
    ]);
  });
}

async function swipeFilterUp(page: Page) {
  test.skip(
    page.context().browser()?.browserType().name() !== 'chromium',
    'Touches are sent through Chromium CDP.',
  );
  const layer = filterPanel(page).root;
  await animationsSettled(layer);
  const box = await boxOf(layer);
  const touch = await page.context().newCDPSession(page);
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2 + 120;
  await touch.send('Input.dispatchTouchEvent', {type: 'touchStart', touchPoints: [{x, y}]});
  for (let step = 1; step <= 10; step++) {
    await touch.send('Input.dispatchTouchEvent', {
      type: 'touchMove',
      touchPoints: [{x, y: y - step * 24}],
    });
    await page.evaluate(() => new Promise(requestAnimationFrame));
  }
  await touch.send('Input.dispatchTouchEvent', {type: 'touchEnd', touchPoints: []});
  await touch.detach();
  await expect
    .poll(() =>
      layer.evaluate((element) =>
        [...element.querySelectorAll('*')].some((child) => child.scrollTop > 0),
      ),
    )
    .toBe(true);
}

test('touch category filtering uses readable search text and finger-sized choices', async ({
  page,
  bankData,
}) => {
  await addPurchase(bankData);
  await page.goto('/transactions');
  const filters = filterPanel(page);
  const sheet = await filters.open('Category');
  const search = sheet.getByRole('combobox', {name: 'Find category'});
  await swipeFilterUp(page);
  expect(await page.evaluate(() => Reflect.get(window, 'selectionHaptics') as number[])).toEqual(
    [],
  );
  await expect(search).toBeVisible();
  await expect(search).toHaveCSS('font-size', '16px');
  await search.tap();
  await search.fill('Groc');
  const option = filters.option('Groceries');
  expect((await boxOf(option)).height).toBeGreaterThanOrEqual(44);
  await option.tap();
  await expect(option).toHaveAttribute('aria-selected', 'true');
  expect(await page.evaluate(() => Reflect.get(window, 'selectionHaptics') as number[])).toEqual([
    8,
  ]);
  await filters.close();
  await expect(page).toHaveURL(/GROCERIES/);
});

test('on a wide touch screen the Filters pop-up opens a filter with its search box unfocused, and a tap focuses it', async ({
  page,
  bankData,
}) => {
  await addPurchase(bankData);
  await page.setViewportSize({width: 1024, height: 850});
  await page.goto('/transactions');
  const layer = await filterPanel(page).open('Category');
  const search = layer.getByRole('combobox', {name: 'Find category'});
  await expect(layer.getByRole('option').first()).toBeVisible();
  await expect(search).not.toBeFocused();
  await search.tap();
  await expect(search).toBeFocused();
});

test('touch verification-code entry uses readable digits across the phone field', async ({
  page,
  unverifiedAccount: _account,
}) => {
  await page.goto('/verify-email');
  const form = verifyEmailForm(page);
  const input = form.code;
  await expect(input).toBeVisible();
  await input.tap();
  await input.fill('123456');
  const digit = page.getByText('1', {exact: true});
  await expect(digit).toHaveCSS('font-size', '16px');
  // WebKit: can measure a box mid-transition.
  await expect.poll(async () => (await boxOf(digit)).height).toBeGreaterThanOrEqual(44);
  expect(
    await input.evaluate((element) => parseFloat(getComputedStyle(element).fontSize)),
  ).toBeGreaterThanOrEqual(16);
  await form.password.fill('example-password');
  await expect(form.verify).toBeEnabled();
  await expectNoHorizontalOverflow(page);
});

test('Trends period and comparison choices are finger-sized and select quietly', async ({
  page,
  bankData,
}) => {
  await openInsights(page, bankData, cashFlowBankData(), '/trends');
  for (const name of ['Previous month', 'Next month']) {
    const step = await boxOf(page.getByRole('button', {name}));
    expect(Math.min(step.width, step.height)).toBeGreaterThanOrEqual(44);
  }
  await shownPeriod(page, 'Nov 2026').tap();
  const periods = page.getByRole('dialog', {name: 'Choose a month or year'});
  const year = periods.getByRole('radio', {name: 'All of 2026'});
  await expect(periods.getByRole('radio', {name: 'November 2026'})).toBeFocused();
  await expect(year).toBeVisible();
  await animationsSettled(periods);
  for (const button of await periods.getByRole('radio').all())
    expect((await boxOf(button)).height).toBeGreaterThanOrEqual(44);
  await year.tap();
  await expect(shownPeriod(page, '2026')).toBeVisible();
  await page.getByRole('button', {name: /^Compared with/}).tap();
  const comparisons = page.getByRole('dialog', {name: 'Compare with'});
  await animationsSettled(comparisons);
  for (const choice of await comparisons.getByRole('radio').all())
    expect((await boxOf(choice)).height).toBeGreaterThanOrEqual(44);
  await expect(comparisons.getByRole('radio', {name: 'Usual year'})).toBeFocused();
  await comparisons.getByRole('radio', {name: 'Previous year'}).tap();
  await expect(page).toHaveURL(/compare=previous/);
  await expect(comparisons).toHaveCount(0);

  const phone = page.viewportSize()!;
  await page.getByRole('button', {name: /^Compared with/}).tap();
  await expect(comparisons).toBeVisible();
  await page.setViewportSize({width: 844, height: 390});
  await expect(page.getByRole('menuitemradio', {name: 'Previous year'})).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('menu')).toHaveCount(0);
  await page.setViewportSize(phone);
  await expect(page.getByRole('button', {name: /^Compared with/})).toBeVisible();
  await expect(comparisons).toHaveCount(0);
  expect(await page.evaluate(() => Reflect.get(window, 'selectionHaptics') as number[])).toEqual(
    [],
  );
  await expectNoHorizontalOverflow(page);
});

test('on a short phone a swipe scrolls the period choices to the whole year', async ({
  page,
  bankData,
}) => {
  test.skip(
    page.context().browser()?.browserType().name() !== 'chromium',
    'Touches are sent through Chromium CDP.',
  );
  await page.setViewportSize({width: 320, height: 400});
  await openInsights(page, bankData, cashFlowBankData(), '/trends');
  await shownPeriod(page, 'Nov 2026').tap();
  const periods = page.getByRole('dialog', {name: 'Choose a month or year'});
  const year = periods.getByRole('radio', {name: 'All of 2026'});
  await expect(year).not.toBeInViewport({ratio: 1});
  await animationsSettled(periods);
  const box = await boxOf(periods);
  await dragFingerDown(page, {x: box.x + box.width / 2, y: box.y + box.height - 20}, -200);
  await expect(year).toBeInViewport({ratio: 1});
  await year.tap();
  await expect(shownPeriod(page, '2026')).toBeVisible();
});

test('a choice opened upright and dismissed sideways is closed when the phone turns back', async ({
  page,
  freshAccount: _account,
}) => {
  await page.setViewportSize({width: 390, height: 844});
  const size = await openExpirationSelect(page);
  await size.tap();
  await expect(expirationOption(page, '1 year')).toBeVisible();
  await page.setViewportSize({width: 844, height: 390});
  await expect(expirationOption(page, '1 year')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(expirationOption(page, '1 year')).toHaveCount(0);
  await page.setViewportSize({width: 390, height: 844});
  await expect(size).toBeVisible();
  await expect(expirationOption(page, '1 year')).toHaveCount(0);
});

test('reduced-motion touch selections commit quietly', async ({page, bankData}) => {
  await addPurchase(bankData);
  await page.emulateMedia({reducedMotion: 'reduce'});
  const size = await openExpirationSelect(page);
  await size.tap();
  await expect(page.getByRole('dialog', {name: 'Expiration'})).toHaveCSS('animation-name', 'none');
  await expirationOption(page, '1 year').tap();
  await expect(size).toHaveText('1 year');
  await page.goto('/transactions');
  const filters = filterPanel(page);
  const sheet = await filters.open('Category');
  await swipeFilterUp(page);
  await sheet.getByRole('combobox', {name: 'Find category'}).fill('Groc');
  await filters.option('Groceries').tap();
  await filters.close();
  await expect(page).toHaveURL(/GROCERIES/);
  expect(await page.evaluate(() => Reflect.get(window, 'selectionHaptics') as number[])).toEqual(
    [],
  );
});

for (const support of ['unavailable', 'restricted']) {
  test(`touch selections work when haptics are ${support}`, async ({page, bankData}) => {
    await addPurchase(bankData);
    const size = await openExpirationSelect(page);
    await page.evaluate((mode) => {
      Object.defineProperty(navigator, 'vibrate', {
        configurable: true,
        value:
          mode === 'unavailable'
            ? undefined
            : () => {
                throw new Error('Feedback restricted');
              },
      });
    }, support);
    await size.tap();
    await expirationOption(page, '1 year').tap();
    await expect(size).toHaveText('1 year');
    await settingsDialog(page).root.getByRole('button', {name: 'Cancel', exact: true}).tap();
    await settingsDialog(page).root.getByRole('button', {name: 'Close Settings'}).tap();
    await page.getByRole('link', {name: 'Transactions'}).tap();
    const filters = filterPanel(page);
    const sheet = await filters.open('Category');
    await swipeFilterUp(page);
    await sheet.getByRole('combobox', {name: 'Find category'}).fill('Groc');
    await filters.option('Groceries').tap();
    await filters.close();
    await expect(page).toHaveURL(/GROCERIES/);
  });
}

test('cancelled touch selection leaves the value unchanged and keyboard selection stays quiet', async ({
  page,
  browserName,
  freshAccount: _account,
}) => {
  test.skip(browserName !== 'chromium', 'Touches are sent through Chromium CDP.');
  const size = await openExpirationSelect(page);
  await size.tap();
  const option = expirationOption(page, '1 year');
  await expect.poll(async () => (await boxOf(option)).height).toBeGreaterThanOrEqual(44);
  const box = await boxOf(option);
  const touch = await page.context().newCDPSession(page);
  await touch.send('Input.dispatchTouchEvent', {
    type: 'touchStart',
    touchPoints: [{x: box.x + box.width / 2, y: box.y + box.height / 2}],
  });
  await touch.send('Input.dispatchTouchEvent', {type: 'touchCancel', touchPoints: []});
  await touch.detach();
  await expect(option).toHaveAttribute('aria-checked', 'false');
  await expect(expirationOption(page, '90 days')).toBeChecked();
  expect(await page.evaluate(() => Reflect.get(window, 'selectionHaptics') as number[])).toEqual(
    [],
  );
  await option.focus();
  await option.press('Enter');
  await expect(size).toHaveText('1 year');
  expect(await page.evaluate(() => Reflect.get(window, 'selectionHaptics') as number[])).toEqual(
    [],
  );
});

test.describe('precise-pointer controls', () => {
  test.use({isMobile: false, hasTouch: false, viewport: {width: 1440, height: 900}});

  test('mouse and keyboard selections commit without haptics', async ({page, bankData}) => {
    await addPurchase(bankData);
    const size = await openExpirationSelect(page);
    await size.click();
    await page.getByRole('option', {name: '30 days', exact: true}).click();
    await expect(size).toHaveText('30 days');
    await size.focus();
    await size.press('ArrowDown');
    await page.getByRole('option', {name: '1 year', exact: true}).focus();
    await page.keyboard.press('Enter');
    await expect(size).toHaveText('1 year');
    await page.goto('/transactions');
    const filters = filterPanel(page);
    const layer = await filters.open('Category');
    const search = layer.getByRole('combobox', {name: 'Find category'});
    await search.fill('Groc');
    await filters.option('Groceries').click();
    await search.fill('Shopping');
    await search.press('ArrowDown');
    await search.press('Enter');
    await filters.close();
    await expect(page).toHaveURL(/GROCERIES.*SHOPPING|SHOPPING.*GROCERIES/);
    expect(await page.evaluate(() => Reflect.get(window, 'selectionHaptics') as number[])).toEqual(
      [],
    );
  });
});

test('pending touch token creation keeps its expiration locked and quiet', async ({
  page,
  freshAccount: _account,
}) => {
  const release = await holdRequests(page, '**/personal-access-tokens', {
    method: 'POST',
    then: (route) => fulfillError(route, 500, 'Example creation failure'),
  });
  await page.goto('/settings/integrations');
  await page.getByRole('button', {name: 'New token', exact: true}).tap();
  const dialog = settingsDialog(page).root;
  await dialog.getByRole('textbox', {name: 'Name', exact: true}).fill('Example client');
  await dialog.getByLabel('Current password', {exact: true}).fill('example-password');
  const expiration = dialog.getByRole('combobox', {name: 'Expiration'});
  const selectedExpiration = await expiration.innerText();
  await dialog.getByRole('button', {name: 'Create token', exact: true}).tap();
  try {
    await expect(expiration).toBeDisabled();
    const box = await boxOf(expiration);
    await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
    await expect(page.getByRole('listbox')).toBeHidden();
    await expect(expiration).toHaveText(selectedExpiration);
    expect(await page.evaluate(() => Reflect.get(window, 'selectionHaptics') as number[])).toEqual(
      [],
    );
  } finally {
    release();
  }
  await expect(dialog.getByRole('alert')).toContainText("Couldn't create your token");
  await expect(expiration).toBeEnabled();
});
