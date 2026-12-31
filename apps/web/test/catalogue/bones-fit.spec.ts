import {expect, test} from '@playwright/test';

import {openCatalogue} from '../utils/catalogue';

test('a grey line longer than its row ends round at the row’s edge', async ({page}) => {
  await openCatalogue(page, {sections: ['loading']});
  const lines = page.locator('[data-sample="bones-narrow"] .truncate > .word-bone');
  const widths = await lines.evaluateAll((all) =>
    all.map((line) => ({
      line: parseFloat(getComputedStyle(line, '::after').width),
      room: line.parentElement!.clientWidth,
    })),
  );
  expect(widths.length).toBeGreaterThan(0);
  for (const {line, room} of widths) expect(line).toBeLessThanOrEqual(room + 0.5);
});
