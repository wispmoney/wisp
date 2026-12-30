import {type Locator, type Page, expect} from '@playwright/test';

import {atLargeText, atUsualText, outside} from './layout';

export const brokenWords = (texts: Locator) =>
  texts.filter({visible: true}).evaluateAll((elements) =>
    elements.flatMap((element) => {
      const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
      const broken: string[] = [];
      while (walker.nextNode()) {
        const node = walker.currentNode;
        for (const {0: word, index} of node.textContent!.matchAll(/\p{L}+/gu)) {
          const range = document.createRange();
          range.setStart(node, index);
          range.setEnd(node, index + word.length);
          const lines = new Set([...range.getClientRects()].map(({top}) => Math.round(top)));
          if (lines.size > 1) broken.push(word);
        }
      }
      return broken;
    }),
  );

export const LONG_EMAIL = 'firstname.middlename.lastname@example.com';

export async function expectLongEmailFits(page: Page, within: Locator, count = 1) {
  const addresses = within.getByText(LONG_EMAIL);
  await expect(addresses).toHaveCount(count);
  for (const atSize of [atUsualText, atLargeText])
    await atSize(page, async () => {
      expect((await outside(within, 'p, strong, span, button')).filter(Boolean)).toEqual([]);
      const broken = await brokenWords(addresses);
      expect(broken.filter((word) => ['example', 'com'].includes(word))).toEqual([]);
    });
}
