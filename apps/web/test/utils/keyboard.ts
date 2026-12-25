import type {Locator, Page} from '@playwright/test';

import {expect} from '../fixtures';

export async function tabTo(control: Locator, key: 'Tab' | 'Shift+Tab' = 'Tab') {
  const isFocused = () => control.evaluate((element) => element === document.activeElement);
  for (let step = 0; step < 60 && !(await isFocused()); step++)
    await control.page().keyboard.press(key);
  await expect(control).toBeFocused();
}

export async function chooseByKeyboard(
  {more, menu}: {more: Locator; menu: Locator},
  choice: Locator,
) {
  const {keyboard} = more.page();
  await more.focus();
  await keyboard.press('Enter');
  await menu.waitFor();
  const key = (await menu.getAttribute('role')) === 'menu' ? 'ArrowDown' : 'Tab';
  await expect(async () => {
    await keyboard.press(key);
    await expect(choice).toBeFocused({timeout: 100});
  }).toPass({intervals: [0]});
  await keyboard.press('Enter');
}

const STOPS = 20;
const SCROLL_SETTLES_MS = 500;

const coveredControl = (page: Page) =>
  page.evaluate(() => {
    const control = document.activeElement;
    if (!control || control === document.body) return null;
    const {x, y, width, height} = control.getBoundingClientRect();
    const row = control.closest('li');
    const shows = [0.1, 0.3, 0.5, 0.7, 0.9].some((across) =>
      [0.1, 0.3, 0.5, 0.7, 0.9].some((down) => {
        const top = document.elementFromPoint(x + width * across, y + height * down);
        return top && (control.contains(top) || top.contains(control) || row?.contains(top));
      }),
    );
    return shows ? null : (control.getAttribute('aria-label') ?? control.textContent);
  });

export async function coveredStops(page: Page) {
  const covered: string[] = [];
  for (const key of ['Tab', 'Shift+Tab'])
    for (let stop = 0; stop < STOPS; stop++) {
      await page.keyboard.press(key);
      const settled = Date.now() + SCROLL_SETTLES_MS;
      let name = await coveredControl(page);
      while (name !== null && Date.now() < settled) name = await coveredControl(page);
      if (name !== null) covered.push(`${key} ${name}`);
    }
  return covered;
}
