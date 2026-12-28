import {expect, test} from '@playwright/test';

import {openCatalogue} from '../utils/catalogue';
import {atLargeText, atUsualText, boxOf} from '../utils/layout';

const FRAMED = [
  'page-message-warning',
  'page-message-action',
  'page-message-closable',
  'page-message-long',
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
            const lineOf = (text: Node) => {
              const parent = text.parentElement!;
              const line = parseFloat(getComputedStyle(parent).lineHeight);
              const range = document.createRange();
              range.selectNodeContents(text);
              return [...range.getClientRects()].map(({top, bottom, left}) => {
                const room = (line - (bottom - top)) / 2;
                return {top: top - room, bottom: bottom + room, left};
              });
            };
            const texts: {top: number; bottom: number; left: number}[] = [];
            const walker = document.createTreeWalker(frame, NodeFilter.SHOW_TEXT);
            while (walker.nextNode())
              if (walker.currentNode.textContent!.trim()) texts.push(...lineOf(walker.currentNode));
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
