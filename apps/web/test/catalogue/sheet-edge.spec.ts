import {expect, test} from '@playwright/test';

import {openCatalogue} from '../utils/catalogue';
import {themeColour} from '../utils/panel-chart';

test('in the dark theme every sheet and question on a phone has a hairline on its upper edge, which takes no room', async ({
  page,
}) => {
  await page.setViewportSize({width: 390, height: 844});
  await openCatalogue(page, {sections: ['layers', 'menus', 'dialogs'], theme: 'dark'});
  const rule = (await themeColour(page, 'rule')).replace(/[()]/g, '\\$&');
  const layer = page.locator('[data-layer]');
  for (const opener of ['filters-open', 'tall-open', 'menu-open', 'dialog-open']) {
    await page.locator(`[data-sample="${opener}"]`).click();
    await expect(layer, opener).toHaveCSS(
      'box-shadow',
      new RegExp(`${rule} 0px 1px 0px 0px inset`),
    );
    await expect(layer, opener).toHaveCSS('border-top-width', '0px');
    await page.keyboard.press('Escape');
    await expect(layer).toHaveCount(0);
  }
});
