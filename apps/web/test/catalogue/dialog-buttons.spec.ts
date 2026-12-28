import {expect, test} from '@playwright/test';

import {openCatalogue} from '../utils/catalogue';
import {animationsSettled} from '../utils/layout';

const QUESTIONS = [
  'dialog-open',
  'confirm-open',
  'revoke-open',
  'locked-open',
  'running-open',
  'blocked-open',
  'offline-confirm-open',
  'failed-confirm-open',
];

for (const width of [320, 390, 1480])
  test(`at ${width}px the two answers of every question are equally wide`, async ({page}) => {
    test.slow();
    await page.setViewportSize({width, height: 900});
    await openCatalogue(page, {sections: ['dialogs', 'failures']});
    const dialog = page.getByRole('alertdialog');
    for (const question of QUESTIONS) {
      await page.locator(`[data-sample="${question}"]`).click();
      await animationsSettled(dialog);
      const [cancel, answer] = await dialog
        .locator('[data-variant="quiet"], [type="submit"]')
        .evaluateAll((buttons: HTMLElement[]) => buttons.map((button) => button.offsetWidth));
      expect(answer, question).toBe(cancel);
      await page.keyboard.press('Escape');
      await expect(dialog).toHaveCount(0);
    }
  });
