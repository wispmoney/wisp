import {cashFlowBankData} from '../../data/home-bank-data.data';
import {expect, openQuickSearch, quickSearch, test, transactionList} from '../../fixtures';
import {holdRequests} from '../../utils/api-mocks';
import {nextFrames} from '../../utils/bank-refresh';
import {expectLoaded} from '../../utils/layout';

// Playwright: page.route misses requests a service worker answers.
test.use({serviceWorkers: 'block'});

const PANEL_CODE = '**/assets/quick-search-*.js';

for (const {computer, userAgent, held, named, shown} of [
  {computer: 'a Mac', userAgent: 'Macintosh', held: 'Meta', named: '/ Meta+K', shown: '⌘K'},
  {
    computer: 'other computers',
    userAgent: 'Windows',
    held: 'Control',
    named: '/ Control+K',
    shown: 'Ctrl+K',
  },
])
  test.describe(`on ${computer}`, () => {
    test.use({userAgent});
    const chord = `${held}+k`;

    test(`${chord} opens quick search, also from a text field, closes it again, also before it has loaded, and does nothing over an open sheet`, async ({
      page,
      bankData,
    }) => {
      await bankData(cashFlowBankData());
      const release = await holdRequests(page, PANEL_CODE);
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

      await page.keyboard.press(chord);
      await expect(field).toBeFocused();
      await page.setViewportSize({width: 999, height: 800});
      await expect(layer).toHaveCount(0);
      await expect(button).toHaveCount(0);
      await page.keyboard.press(chord);
      await nextFrames(page);
      await expect(layer).toHaveCount(0);
      expect(await heldBack.jsonValue()).toEqual([
        true,
        true,
        true,
        true,
        true,
        false,
        true,
        false,
      ]);
    });

    test(`the search button shows a tooltip with ${shown} under the mouse, gone once quick search opens, and by keyboard, and is spoken as Search`, async ({
      page,
      bankData,
    }) => {
      await bankData(cashFlowBankData());
      await page.goto('/transactions');
      await expectLoaded(page);
      const {button, field} = quickSearch(page);
      const tooltip = page.locator('[data-layer=tooltip]');
      await button.hover();
      await expect(tooltip).toHaveText(`Search, ${shown}`);
      await expect(button).toHaveAccessibleName('Search');
      await expect(button).toHaveAccessibleDescription('');
      await page.keyboard.press(chord);
      await expect(field).toBeFocused();
      await expect(tooltip).toHaveCount(0);
      await page.mouse.move(0, 0);
      await page.keyboard.press('Escape');
      await expect(field).toHaveCount(0);

      await button.focus();
      await page.keyboard.press('Shift+Tab');
      await page.keyboard.press('Tab');
      await expect(button).toBeFocused();
      await expect(tooltip).toHaveText(`Search, ${shown}`);
      await page.keyboard.press('Escape');
      await expect(tooltip).toHaveCount(0);
      await expect(button).toBeFocused();
    });
  });

test.describe('on a tablet', () => {
  test.use({viewport: {width: 1024, height: 768}, hasTouch: true, isMobile: true});

  test('the search button opens quick search and shows no tooltip after a press beside it, after Back, by keyboard or under a trackpad', async ({
    page,
    bankData,
  }) => {
    await page.clock.install();
    await bankData(cashFlowBankData());
    await page.goto('/transactions');
    await expectLoaded(page);
    const {button, field, layer} = quickSearch(page);
    const expectNoTooltip = async () => {
      await page.clock.runFor(1000);
      await nextFrames(page);
      await expect(page.locator('[data-layer=tooltip]')).toHaveCount(0);
    };
    await button.tap();
    await expect(field).toBeFocused();
    await page.touchscreen.tap(20, 700);
    await expect(layer).toHaveCount(0);
    await expect(button).toBeFocused();
    await expectNoTooltip();

    await transactionList(page).search.fill('book');
    await expect(page).toHaveURL(/search=book/);
    await button.tap();
    await expect(field).toBeFocused();
    await page.keyboard.type('book');
    await expect(field).toHaveValue('book');
    await page.goBack();
    await expect(page).toHaveURL(/\/transactions$/);
    await expect(layer).toHaveCount(0);
    await expectNoTooltip();

    await button.focus();
    await page.keyboard.press('Shift+Tab');
    await page.keyboard.press('Tab');
    await expect(button).toBeFocused();
    await expectNoTooltip();

    await button.hover();
    await expectNoTooltip();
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
