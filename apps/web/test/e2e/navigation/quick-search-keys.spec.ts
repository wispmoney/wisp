import {cashFlowBankData} from '../../data/home-bank-data.data';
import {expect, openQuickSearch, quickSearch, test, transactionList} from '../../fixtures';
import {holdRequests} from '../../utils/api-mocks';
import {nextFrames} from '../../utils/bank-refresh';
import {expectLoaded} from '../../utils/layout';

// Playwright: page.route misses requests a service worker answers.
test.use({serviceWorkers: 'block'});

const PANEL_CODE = '**/assets/quick-search-*.js';

for (const {computer, userAgent, held, named} of [
  {computer: 'a Mac', userAgent: 'Macintosh', held: 'Meta', named: '/ Meta+K'},
  {computer: 'other computers', userAgent: 'Windows', held: 'Control', named: '/ Control+K'},
])
  test.describe(`on ${computer}`, () => {
    test.use({userAgent});
    const chord = `${held}+k`;

    test(`${chord} opens quick search, also from a text field, closes it again, also before it has loaded, and does nothing over an open sheet`, async ({
      page,
      bankData,
    }) => {
      await bankData(cashFlowBankData());
      await page.goto('/transactions');
      await expectLoaded(page);
      const {button, field, layer} = quickSearch(page);
      await expect(button).toHaveAttribute('aria-keyshortcuts', named);
      const heldBack = await page.evaluateHandle(() => {
        const presses: boolean[] = [];
        window.addEventListener('keydown', (event) => {
          if (event.key === 'k') presses.push(event.defaultPrevented);
        });
        return presses;
      });
      const release = await holdRequests(page, PANEL_CODE);
      try {
        await page.keyboard.press(chord);
        await expect.poll(() => release.held.length).toBe(1);
        await page.keyboard.press(chord);
        const loaded = page.waitForResponse(PANEL_CODE);
        release();
        await (await loaded).finished();
      } finally {
        release();
      }
      await nextFrames(page);
      await expect(layer).toHaveCount(0);

      const {search} = transactionList(page);
      await search.fill('book');
      await page.keyboard.press(chord);
      await expect(field).toBeFocused();
      await expect(field).toHaveValue('');
      await expect(page).toHaveURL(/search=book/);
      await nextFrames(page);
      await expect(field).toBeFocused();
      await page.keyboard.down(held);
      await page.keyboard.down('k');
      await expect(layer).toHaveCount(0);
      await page.keyboard.down('k');
      await page.keyboard.up('k');
      await page.keyboard.up(held);
      await expect(search).toBeFocused();
      await expect(search).toHaveValue('book');

      await page.getByRole('button', {name: /^Filters/}).click();
      const filters = page.getByRole('dialog', {name: 'Filters'});
      await expect(filters).toBeVisible();
      await page.keyboard.press(chord);
      await nextFrames(page);
      await expect(layer).toHaveCount(0);
      await page.keyboard.press('Escape');
      await expect(filters).toHaveCount(0);

      await page.setViewportSize({width: 999, height: 800});
      await expect(button).toHaveCount(0);
      await page.keyboard.press(chord);
      await nextFrames(page);
      await expect(layer).toHaveCount(0);
      expect(await heldBack.jsonValue()).toEqual([true, true, true, true, true, false, false]);
    });
  });

test('Back and Forward close quick search over the list they change', async ({page, bankData}) => {
  await bankData(cashFlowBankData());
  await page.goto('/transactions');
  await expectLoaded(page);
  const {layer} = await openQuickSearch(page);
  await page.keyboard.press('Escape');
  await transactionList(page).search.fill('book');
  await expect(page).toHaveURL(/search=book/);
  await transactionList(page).search.blur();

  await openQuickSearch(page);
  await page.goBack();
  await expect(page).toHaveURL(/\/transactions$/);
  await expect(layer).toHaveCount(0);
  await openQuickSearch(page);
  await page.goForward();
  await expect(page).toHaveURL(/search=book/);
  await expect(layer).toHaveCount(0);
});
