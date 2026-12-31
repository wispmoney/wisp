import {expect, test} from '@playwright/test';

import {openCatalogue} from '../utils/catalogue';
import {animationsSettled} from '../utils/layout';

const USUAL = {320: 24, 390: 24, 1480: 24};
const HOLDS_A_LINE = {320: 60, 390: 38, 1480: 38};
const QUESTIONS = Object.entries({
  'dialog-open': HOLDS_A_LINE,
  'confirm-open': HOLDS_A_LINE,
  'revoke-open': HOLDS_A_LINE,
  'locked-open': USUAL,
  'running-open': USUAL,
  'blocked-open': USUAL,
  'offline-confirm-open': USUAL,
  'failed-confirm-open': HOLDS_A_LINE,
});

for (const width of [320, 390, 1480] as const)
  test(`at ${width}px the two answers of every question are equally wide, close under what stands above them`, async ({
    page,
  }) => {
    test.slow();
    await page.setViewportSize({width, height: 900});
    await openCatalogue(page, {sections: ['dialogs', 'failures']});
    const dialog = page.getByRole('alertdialog');
    for (const [question, space] of QUESTIONS) {
      await page.locator(`[data-sample="${question}"]`).click();
      await animationsSettled(dialog);
      const [cancel, answer] = await dialog
        .locator('[data-variant="quiet"], [type="submit"]')
        .evaluateAll((buttons: HTMLElement[]) => buttons.map((button) => button.offsetWidth));
      expect(answer, question).toBe(cancel);
      const above = await dialog.locator('form').evaluate((form) => {
        const holdsOnlyALine = (part: Element) =>
          part.querySelector('[role="alert"]') !== null && !part.querySelector('input');
        const parts = [...form.children];
        const answers = parts.findIndex((part) => part.querySelector('[type="submit"]'));
        const words = parts.slice(0, answers).filter((part) => !holdsOnlyALine(part));
        const {bottom} = words[words.length - 1].getBoundingClientRect();
        return parts[answers].getBoundingClientRect().top - bottom;
      });
      expect(above, question).toBeLessThanOrEqual(space[width] + 0.5);
      expect(above, question).toBeGreaterThanOrEqual(USUAL[width] - 0.5);
      await page.keyboard.press('Escape');
      await expect(dialog).toHaveCount(0);
    }
  });
