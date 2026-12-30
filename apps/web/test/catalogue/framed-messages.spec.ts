import {expect, test} from '@playwright/test';

import {openCatalogue} from '../utils/catalogue';
import {atLargeText, atUsualText, boxOf} from '../utils/layout';

const FRAMED = [
  'page-message-warning',
  'page-message-action',
  'page-message-closable',
  'page-message-long',
  'page-message-list',
  'message-line',
];

for (const width of [320, 390, 1000, 1440])
  test(`at ${width}px a framed message has one inner distance on every side, and its close button one in the top right corner`, async ({
    page,
  }) => {
    await page.setViewportSize({width, height: 900});
    await openCatalogue(page, {sections: ['page-messages']});
    const measure = async (at: string) => {
      for (const sample of FRAMED) {
        const {inner, corner, fits} = await page
          .locator(`[data-sample="${sample}"]`)
          .evaluate((frame) => {
            const edge = frame.getBoundingClientRect();
            const button = frame.querySelector('[aria-label="Close"]')?.getBoundingClientRect();
            const titleLine = parseFloat(
              getComputedStyle(frame.querySelector('h3, p')!).lineHeight,
            );
            const words = [...frame.querySelectorAll('h3, p')].map((line) =>
              line.getBoundingClientRect(),
            );
            const onTitleLine = [...frame.querySelectorAll('[data-variant="text"]')].map(
              (action) => {
                const {top, height} = action.getBoundingClientRect();
                const {left} = action.querySelector('span')!.getBoundingClientRect();
                return new DOMRect(left, top + (height - titleLine) / 2, 0, titleLine);
              },
            );
            const texts = [...words, ...onTitleLine];
            const soft = frame.querySelector('[data-variant="soft"]')?.getBoundingClientRect();
            const icon = [...frame.querySelectorAll('svg')]
              .find((one) => !one.closest('button'))
              ?.getBoundingClientRect();
            const parts = soft ? [...texts, soft] : texts;
            const first = Math.min(...texts.map(({top}) => top));
            const last = Math.max(...parts.map(({bottom}) => bottom));
            const start = Math.min(...parts.map(({left}) => left), icon?.left ?? Infinity);
            const corner = button ? [button.top - edge.top, edge.right - button.right] : [0, 0];
            return {
              inner: [first - edge.top, edge.bottom - last, start - edge.left].map(Math.round),
              corner: Math.abs(corner[0] - corner[1]),
              fits: frame.scrollWidth <= frame.clientWidth,
            };
          });
        const where = `${sample}, ${at}: ${inner.join(', ')}`;
        expect(fits, where).toBe(true);
        expect(Math.max(...inner) - Math.min(...inner), where).toBeLessThanOrEqual(1);
        expect(corner, where).toBeLessThan(0.6);
      }
      const oneLine = page.locator('[data-sample="message-line"]');
      const [frame, close] = [await boxOf(oneLine), await boxOf(oneLine.getByRole('button'))];
      const below = frame.y + frame.height - close.y - close.height;
      expect(Math.abs(close.y - frame.y - below), at).toBeLessThan(0.6);
    };
    for (const [text, at] of [
      [atUsualText, 'usual text'],
      [atLargeText, '150% text'],
    ] as const)
      await text(page, () => measure(at));
  });

for (const width of [320, 390])
  test(`at ${width}px a message has its button below its words, which take the whole line`, async ({
    page,
  }) => {
    await page.setViewportSize({width, height: 900});
    await openCatalogue(page, {sections: ['page-messages']});
    const message = page.locator('[data-sample="page-message-closable"]');
    for (const inText of [atUsualText, atLargeText])
      await inText(page, async () => {
        const words = await boxOf(message.locator('p'));
        const show = await boxOf(message.getByRole('button', {name: 'Show'}));
        expect(show.y).toBeGreaterThanOrEqual(words.y + words.height);
        expect(show.x).toBeCloseTo(words.x, 0);
      });
  });
