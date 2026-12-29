import {expect, test} from '@playwright/test';

import {openCatalogue} from '../utils/catalogue';
import {underlineOf} from '../utils/pixels';

test('hovering a link with an arrow underlines all its words, on one line and on two', async ({
  page,
}) => {
  await openCatalogue(page, {sections: ['buttons']});
  const samples = [
    {sample: 'link-text', lines: 1},
    {sample: 'link-text-wrapped', lines: 2},
  ];
  for (const {sample, lines} of samples) {
    const drawn = await underlineOf(page.locator(`[data-sample="${sample}"]`));
    expect(drawn.length, sample).toBeGreaterThanOrEqual(lines);
    expect(Math.min(...drawn), sample).toBeGreaterThan(0.95);
  }
});
