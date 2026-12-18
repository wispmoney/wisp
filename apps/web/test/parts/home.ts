import type {Page} from '@playwright/test';

export function home(page: Page) {
  const main = page.getByRole('main');
  const title = main.getByRole('heading', {
    level: 1,
    name: /^(Home|Good (morning|afternoon|evening), .+)$/,
  });
  const section = (name: string) => main.getByRole('region', {name, exact: true});
  const monthBand = section('This month');
  return {
    title,
    section,
    monthBand,
    pace: monthBand.getByRole('link', {name: /^Spent in /}),
    paceLine: monthBand.getByRole('slider'),
    balance: monthBand.getByRole('link', {name: /^Balance/}),
    emptyStateTitle: main.getByRole('heading', {
      name: 'See where your money goes, from one bank statement',
    }),
    /**
     * The previous page stays on screen while Home's code loads, and leaving before it has loaded makes WebKit abort the
     * import. The router then reloads Home, which cancels the next `page.goto`.
     */
    async arrived() {
      await page.waitForURL('/');
      await title.waitFor({state: 'attached'});
    },
  };
}
