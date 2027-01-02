import type {Page} from '@playwright/test';

type Screen = {width: number; text: string};

export async function showAt(page: Page, {width, text}: Screen) {
  await page.setViewportSize({width, height: 800});
  await page.evaluate(async (size) => {
    document.documentElement.style.fontSize = size;
    for (let frame = 0; frame < 2; frame++) await new Promise(requestAnimationFrame);
  }, text);
  return `${width}px, ${text} text`;
}

export async function* atUsualAndLargeText(page: Page, widths: readonly number[]) {
  for (const width of widths)
    for (const text of ['100%', '150%']) yield await showAt(page, {width, text});
}
