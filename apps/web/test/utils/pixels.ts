import type {Page} from '@playwright/test';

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
