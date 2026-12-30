import type {Locator} from '@playwright/test';

import {MOCK_CONNECTION} from '../../data/bank-connection.data';
import {addDataPage, expect, test} from '../../fixtures';
import {mockBankConnections} from '../../utils/api-mocks';
import {CHECKING, importSummary, mockFileImport} from '../../utils/file-import';
import {allOf, animationsSettled, atLargeText, atUsualText, boxOf} from '../../utils/layout';

const PARTLY_UNDER = 8;
const NAME = 'Example household shared everyday spending account';

// Playwright: page.route misses requests a service worker answers.
test.use({serviceWorkers: 'block'});

for (const {width, height, text, size} of [
  {width: 1280, height: 720, text: atUsualText, size: 'usual'},
  {width: 1000, height: 700, text: atLargeText, size: '150%'},
])
  test(`in a ${width} by ${height} window at ${size} text, the button of a long step stays in view, clear of the focused row, and ends right under the content`, async ({
    page,
    freshAccount: _account,
  }) => {
    await page.setViewportSize({width, height});
    const [account] = importSummary().accounts;
    const summary = importSummary({
      rowsDoubtful: 0,
      accounts: Array.from({length: 12}, (_, index) => ({
        ...account,
        id: `00000000-0000-4000-8000-0000000007${10 + index}`,
        name: `${NAME} ${index + 1}, ${NAME}`,
      })),
    });
    await mockBankConnections(page, [
      {
        ...MOCK_CONNECTION,
        bankAccounts: summary.accounts.map(({id, name}) => ({...CHECKING, id, name, alias: name})),
      },
    ]);
    await mockFileImport(page, {imports: [summary]});
    await page.goto(`/add-data?step=summary&import=${summary.id}`);
    const {root} = addDataPage(page);
    const home = root.getByRole('button', {name: 'Go to Home'});
    const rows = root.getByRole('listitem').filter({hasText: NAME}).getByRole('link');
    await expect(rows).toHaveCount(summary.accounts.length);

    const underButtons = async (row: Locator) => {
      const top = await home.evaluate(
        (button) => button.parentElement!.getBoundingClientRect().top,
      );
      const {y, height} = await boxOf(row);
      return y + height - top;
    };
    const scrollBy = (top: number) =>
      rows
        .first()
        .evaluate(
          (row, top) => row.closest('[data-page-scroller]')!.scrollBy({top, behavior: 'instant'}),
          top,
        );
    await text(page, async () => {
      await animationsSettled(root);
      await scrollBy(-5000);
      await expect(home).toBeInViewport({ratio: 1});
      expect(await underButtons(rows.last())).toBeGreaterThan(0);

      await rows.first().focus();
      for (const [index, row] of (await allOf(rows)).entries()) {
        await expect(row).toBeFocused();
        await expect.poll(() => underButtons(row)).toBeLessThanOrEqual(0);
        if (index + 1 === summary.accounts.length) break;
        await scrollBy((await underButtons(rows.nth(index + 1))) - PARTLY_UNDER);
        await page.keyboard.press('Tab');
      }
      await scrollBy(5000);
      await expect(home).toBeInViewport({ratio: 1});
      expect(await underButtons(rows.last())).toBeLessThanOrEqual(0);
    });
  });

test('on a phone, the button row hides what lies under it, also when the page ends with a closed list, and shows no edge at the end', async ({
  page,
  freshAccount: _account,
}) => {
  await page.setViewportSize({width: 390, height: 568});
  await page.goto('/add-data?step=bank');
  const {root} = addDataPage(page);
  await root.getByRole('option', {name: 'Another bank'}).click();
  const choose = root.getByRole('button', {name: 'Choose file'});
  await expect(root.getByRole('heading', {name: 'Get your file from your bank'})).toBeVisible();
  await animationsSettled(root);
  const files = root.getByRole('button', {name: 'Which files can Wisp read?'});
  const looks = () =>
    choose.evaluate((button) => {
      const row = button.parentElement!;
      return {
        ground: getComputedStyle(row).backgroundColor,
        fade: getComputedStyle(row, '::before').opacity,
      };
    });
  const scrollBy = (top: number) =>
    files.evaluate(
      (list, top) => list.closest('[data-page-scroller]')!.scrollBy({top, behavior: 'instant'}),
      top,
    );
  const paper = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
  const covering = {ground: paper, fade: '1'};
  const clear = {ground: 'rgba(0, 0, 0, 0)', fade: '0'};
  await expect(files).toHaveAttribute('aria-expanded', 'false');
  await expect.poll(looks).toEqual(covering);
  await scrollBy(5000);
  await expect.poll(looks).toEqual(clear);
  await files.click();
  await expect(files).toHaveAttribute('aria-expanded', 'true');
  await scrollBy(-5000);
  await expect.poll(looks).toEqual(covering);
});
