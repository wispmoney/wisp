import {expect, test} from '@playwright/test';

import {openCatalogue} from '../utils/catalogue';
import {animationsSettled} from '../utils/layout';

const SCREENS = {phone: {width: 390, height: 844}, wide: {width: 1280, height: 900}};

for (const [name, viewport] of Object.entries(SCREENS)) {
  test(`${name}: a layer held open stays through Escape, a press outside and Close, and goes once it is let go`, async ({
    page,
  }) => {
    await page.setViewportSize(viewport);
    await openCatalogue(page, {sections: ['layers']});
    const layer = page.locator('[data-layer]');
    const opener = page.locator('[data-sample="locked-layer-open"]');
    await opener.click();
    await animationsSettled(layer);
    const close = layer.getByRole('button', {name: 'Close'});
    await expect(close).toHaveAttribute('aria-disabled', 'true');
    await close.dispatchEvent('click');
    await page.keyboard.press('Escape');
    await page.mouse.click(5, 5);
    await expect(layer).toHaveCount(1);
    await expect(layer).not.toHaveAttribute('data-ending-style');
    await layer.getByRole('button', {name: 'The answer arrives'}).click();
    await expect(layer).toHaveCount(0);
    await expect(opener).toBeFocused();
  });

  test(`${name}: a layer that shows something once stays through a press outside, and Escape closes it`, async ({
    page,
  }) => {
    await page.setViewportSize(viewport);
    await openCatalogue(page, {sections: ['layers']});
    const layer = page.locator('[data-layer]');
    await page.locator('[data-sample="once-layer-open"]').click();
    await animationsSettled(layer);
    await page.mouse.click(5, 5);
    await expect(layer).toHaveCount(1);
    await expect(layer).not.toHaveAttribute('data-ending-style');
    await page.keyboard.press('Escape');
    await expect(layer).toHaveCount(0);
  });
}

for (const [name, viewport] of Object.entries(SCREENS))
  test(`${name}: the focus stays on what took it while the menu of a select was closing`, async ({
    page,
  }) => {
    await page.setViewportSize(viewport);
    await page.emulateMedia({reducedMotion: 'no-preference'});
    await openCatalogue(page, {sections: ['select-fields']});
    const layer = page.locator('[data-layer]');
    const next = page.locator('[data-sample="select-field-long"]').getByRole('button');
    await page.locator('[data-sample="select-field"]').getByRole('button').click();
    await animationsSettled(layer);
    await layer.getByText('1 year', {exact: true}).click();
    await next.focus();
    await expect(layer).toHaveCount(0);
    await expect(next).toBeFocused();
  });
