import type {Locator} from '@playwright/test';

import {expect} from '../fixtures';

export async function tabTo(control: Locator, key: 'Tab' | 'Shift+Tab' = 'Tab') {
  const isFocused = () => control.evaluate((element) => element === document.activeElement);
  for (let step = 0; step < 60 && !(await isFocused()); step++)
    await control.page().keyboard.press(key);
  await expect(control).toBeFocused();
}
