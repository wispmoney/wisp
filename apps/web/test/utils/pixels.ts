import type {Locator, Page} from '@playwright/test';

import {themeColour} from './panel-chart';

type Clip = {x: number; y: number; width: number; height: number};

export async function coloursIn(page: Page, clip: Clip) {
  const picture = (await page.screenshot({clip})).toString('base64');
  return page.evaluate(async (source) => {
    const image = new Image();
    image.src = `data:image/png;base64,${source}`;
    await image.decode();
    const canvas = document.createElement('canvas');
    [canvas.width, canvas.height] = [image.width, image.height];
    const context = canvas.getContext('2d')!;
    context.drawImage(image, 0, 0);
    const {data} = context.getImageData(0, 0, image.width, image.height);
    return Array.from({length: data.length / 4}, (_, i) => [...data.slice(i * 4, i * 4 + 3)]);
  }, picture);
}

export const tokenOf = async (page: Page, token: string) =>
  (await themeColour(page, token))
    .match(/[\d.]+/g)!
    .slice(0, 3)
    .map(Number);

export const isLike = (one: number[], other: number[]) =>
  one.every((channel, i) => Math.abs(channel - other[i]) <= 12);

export async function underlineOf(link: Locator) {
  await link.hover();
  const lines = await link.evaluate((element) => {
    element.style.webkitTextFillColor = 'transparent';
    element.style.textDecorationColor = getComputedStyle(element).color;
    element.style.textDecorationSkipInk = 'none';
    for (const icon of element.querySelectorAll('svg')) icon.style.opacity = '0';
    const texts = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
    const boxes: {x: number; y: number; width: number; height: number}[] = [];
    while (texts.nextNode()) {
      const range = document.createRange();
      range.selectNodeContents(texts.currentNode);
      for (const {x, y, width, height} of range.getClientRects())
        if (width >= 4)
          boxes.push({x: Math.ceil(x), y, width: Math.floor(width) - 1, height: height + 2});
    }
    return boxes;
  });
  const shares = [];
  for (const line of lines) {
    const colours = await coloursIn(link.page(), line);
    const isDrawn = (column: number) =>
      colours.some((colour, i) => i % line.width === column && !isLike(colour, colours[0]));
    const columns = Array.from({length: line.width}, (_, column) => isDrawn(column));
    shares.push(columns.filter(Boolean).length / line.width);
  }
  return shares;
}
