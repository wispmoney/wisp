import {type Locator, type Page, expect, test} from '@playwright/test';

import {expectAccessible} from '../utils/accessibility';
import {openCatalogue} from '../utils/catalogue';
import {
  animationsSettled,
  atLargeText,
  boxOf,
  expectOwnFonts,
  expectPressableAcross44px,
} from '../utils/layout';
import {expectPointers} from '../utils/mouse-pointer';
import {PHONE, THEMES, WIDE, bars, button, layer} from '../utils/report-catalogue';

const SIZES = {phone: PHONE, wide: WIDE};

for (const [size, viewport] of Object.entries(SIZES))
  test.describe(`choosing on a ${size}`, () => {
    test.use({viewport, reducedMotion: 'reduce'});

    test('a period is chosen by its length and by stepping, without the layer changing height', async ({
      page,
    }) => {
      await openCatalogue(page, {sections: ['report-scope']});
      const opener = button(page, 'Choose period');
      const chosen = page.getByRole('status', {name: 'Chosen period'});
      const label = layer(page).getByRole('status').first();
      await opener.press('Enter');
      await animationsSettled(layer(page));
      const {height} = await boxOf(layer(page));
      const tab = (name: string) => layer(page).getByRole('tab', {name});
      const [previous, next] = [button(page, 'Previous period'), button(page, 'Next period')];

      await expect(tab('Month')).toHaveAttribute('aria-selected', 'true');
      await expect(layer(page)).toContainText('So far, to 12 Oct');
      await expect(next).toBeDisabled();
      await expect(button(page, 'Show 1 – 31 Oct')).toBeVisible();

      await previous.press('Enter');
      await expect(label).toContainText('1 – 30 Sep');
      await expect(layer(page)).not.toContainText('So far');
      await next.press('Enter');
      await expect(label).toContainText('1 – 31 Oct');
      await expect(next).toBeFocused();
      await next.press('Enter');
      await expect(label).toContainText('1 – 31 Oct');

      await tab('Month').press('ArrowRight');
      await page.keyboard.press('Enter');
      await expect(label).toContainText('1 Oct – 31 Dec');
      await previous.click();
      await previous.click();
      await expect(label).toContainText('1 Apr – 30 Jun');
      await tab('Week').click();
      await expect(label).toContainText('29 Jun – 5 Jul');
      await button(page, 'Current week').click();
      await expect(label).toContainText('12 – 18 Oct');
      await expect(previous).toBeFocused();
      await tab('Year').click();
      await expect(label).toContainText('1 Jan – 31 Dec');
      expect((await boxOf(layer(page))).height).toBe(height);

      await button(page, 'Show 1 Jan – 31 Dec').click();
      await expect(layer(page)).toHaveCount(0);
      await expect(chosen).toHaveText('year 2026-01-01');
      await expect(opener).toBeFocused();

      await opener.click();
      await tab('Custom').click();
      await expect(label).toContainText('1 Jan – 12 Oct');
      await tab('Month').click();
      await expect(label).toContainText('1 – 31 Oct');
      await previous.click();
      await tab('Custom').click();
      await expect(label).toContainText('1 – 30 Sep');
      await previous.click();
      await expect(label).toContainText('2 – 31 Aug');
      await tab('Month').click();
      await expect(label).toContainText('1 – 31 Aug');
      await tab('Custom').click();
      await expect(label).toContainText('2 – 31 Aug');
    });

    test('a range that cannot be shown says why, and closing chooses nothing', async ({page}) => {
      await openCatalogue(page, {sections: ['report-scope']});
      await button(page, 'Choose period').click();
      await layer(page).getByRole('tab', {name: 'Custom'}).click();
      const from = layer(page).getByRole('textbox', {name: 'From'});
      const to = layer(page).getByRole('textbox', {name: 'To'});
      await expect(from).toHaveValue('2026-10-01');
      await expect(to).toHaveValue('2026-10-12');
      const {height} = await boxOf(layer(page));
      const show = layer(page).getByRole('button', {name: /^Show/});

      for (const [first, last, submit, field, words] of [
        ['2026-10-05', '2026-10-04', () => to.press('Enter'), to, 'This is before the first day.'],
        ['2026-10-13', '2026-10-20', () => show.click(), from, 'Choose today or an earlier day.'],
        ['2026-10-01', '20266-10-12', () => show.click(), to, 'Enter a year with 4 digits.'],
        ['2016-01-01', '2026-10-01', () => to.press('Enter'), to, 'Choose at most 3,660 days.'],
      ] as const) {
        await from.fill(first);
        await to.fill(last);
        await expect(field).not.toHaveAttribute('aria-invalid', 'true');
        await submit();
        await expect(field).toHaveAccessibleDescription(words);
        await expect(field).toHaveAttribute('aria-invalid', 'true');
        await expect(layer(page).locator('[aria-invalid="true"]')).toHaveCount(1);
        await expect(field).toBeFocused();
        expect((await boxOf(layer(page))).height).toBe(height);
      }
      await button(page, 'Close').click();
      await expect(page.getByRole('status', {name: 'Chosen period'})).toHaveText(
        'month 2026-10-01',
      );

      await button(page, 'Choose period').click();
      await layer(page).getByRole('tab', {name: 'Custom'}).click();
      await from.fill('2026-09-01');
      await to.fill('2026-09-10');
      await button(page, 'Previous period').click();
      await expect(from).toHaveValue('2026-08-22');
      await to.press('Enter');
      await expect(page.getByRole('status', {name: 'Chosen period'})).toHaveText(
        'custom 2026-08-22 2026-08-31',
      );
    });

    test('accounts are ticked one by one or all at once, and none ticked cannot be shown', async ({
      page,
    }) => {
      await openCatalogue(page, {sections: ['report-scope']});
      const opener = button(page, 'Choose accounts');
      const chosen = opener.locator('xpath=following-sibling::output');
      const account = (name: RegExp) => layer(page).getByRole('button', {name});
      const savings = account(/^Savings account/);
      await opener.press('Enter');
      await expect(savings).toHaveAccessibleName(
        /Savings account.*Sample Savings\s· Imported\s· up to 2\sOct/,
      );
      await expect(button(page, 'Show all accounts')).toBeVisible();
      await savings.press('Space');
      await expect(savings).toHaveAttribute('aria-pressed', 'false');
      await expect(layer(page)).toContainText('3 of 4');
      await button(page, 'Show 3 accounts').click();
      await expect(chosen).toHaveText('daily card long');
      await expect(opener).toBeFocused();

      await opener.click();
      await button(page, 'Select all').click();
      await button(page, 'Show all accounts').click();
      await expect(chosen).toHaveText('every account');
    });

    test('one button selects all accounts or clears them, stays where it is and keeps the focus', async ({
      page,
    }) => {
      await openCatalogue(page, {sections: ['report-scope']});
      await button(page, 'Choose accounts').click();
      const account = (name: RegExp) => layer(page).getByRole('button', {name});
      const [daily, savings] = [account(/^Daily account/), account(/^Savings account/)];
      const [selectAll, clear] = [button(page, 'Select all'), button(page, 'Clear')];
      const places = () =>
        layer(page)
          .getByRole('button')
          .evaluateAll((all) =>
            all.map((one) => {
              const {x, y, width} = one.getBoundingClientRect();
              return [x, y, width].map(Math.round).join();
            }),
          );
      await animationsSettled(layer(page));
      const before = await places();
      await expect(clear).toBeVisible();
      await expect(selectAll).toHaveCount(0);
      await savings.click();
      await expect(clear).toHaveCount(0);
      await selectAll.click();
      await expect(savings).toHaveAttribute('aria-pressed', 'true');
      await expect(clear).toBeFocused();
      await page.keyboard.press('Enter');
      await expect(button(page, 'Show 0 accounts')).toBeDisabled();
      await expect(selectAll).toBeFocused();
      expect(await places()).toEqual(before);
      await daily.click();
      await expect(button(page, 'Show 1 account')).toBeVisible();
    });
  });

test('unfinished choices stay when the window crosses 1000px', async ({page}) => {
  await page.setViewportSize(WIDE);
  await openCatalogue(page, {sections: ['report-scope']});
  await button(page, 'Choose period').click();
  await layer(page).getByRole('tab', {name: 'Custom'}).click();
  await layer(page).getByRole('textbox', {name: 'From'}).fill('2026-02-03');
  await page.setViewportSize(PHONE);
  await expect(page.locator('[data-layer="sheet"]')).toBeVisible();
  await expect(layer(page).getByRole('textbox', {name: 'From'})).toHaveValue('2026-02-03');
  await button(page, 'Show 3 Feb – 12 Oct').click();
  await expect(page.getByRole('status', {name: 'Chosen period'})).toHaveText(
    'custom 2026-02-03 2026-10-12',
  );

  await button(page, 'Choose accounts').click();
  await layer(page)
    .getByRole('button', {name: /^Savings account/})
    .click();
  await page.setViewportSize(WIDE);
  await expect(page.locator('[data-layer="popover"]')).toBeVisible();
  await expect(button(page, 'Show 3 accounts')).toBeVisible();
});

for (const [size, viewport] of Object.entries(SIZES))
  test.describe(`accounts to choose from on a ${size}`, () => {
    test.use({viewport, reducedMotion: 'reduce'});

    test('accounts land on the placeholders they had while loading', async ({page}) => {
      await openCatalogue(page, {sections: ['report-scope']});
      const placesOf = async (lines: Locator) => {
        await animationsSettled(layer(page));
        const {y} = await boxOf(layer(page).getByRole('heading', {name: 'Accounts'}));
        return lines.evaluateAll(
          (all, y) =>
            all.slice(0, 2).map((one) => {
              const box = one.getBoundingClientRect();
              return [box.top - y, box.height].map(Math.round);
            }),
          y,
        );
      };
      await button(page, 'Choose accounts').click();
      const loaded = await placesOf(layer(page).locator('button[aria-pressed]'));
      await button(page, 'Close').click();
      await button(page, 'Accounts still loading').click();
      const loading = layer(page).getByRole('status');
      await expect(loading).toHaveText('Loading accounts…');
      await expect(button(page, 'Clear')).toBeDisabled();
      expect(await placesOf(loading.locator('> :not(:first-child)'))).toEqual(loaded);
    });

    test('accounts that are all hidden or not loaded say so', async ({page}) => {
      await openCatalogue(page, {sections: ['report-scope']});
      await button(page, 'Every account hidden').click();
      await expect(layer(page)).toContainText('No accounts to choose from');
      await expect(layer(page).getByRole('link', {name: 'Open Accounts'})).toHaveAttribute(
        'href',
        /\/accounts$/,
      );
      await expect(layer(page).getByRole('button', {name: /^Show/})).toBeDisabled();
      await button(page, 'Close').click();

      await button(page, 'Accounts not loaded').click();
      await expect(layer(page).getByRole('alert')).toContainText("Couldn't load bank accounts");
      await expect(layer(page).getByRole('button', {name: /^Show/})).toBeDisabled();
    });
  });

test('at 320px and 150% text, placeholders for accounts stay inside the sheet', async ({page}) => {
  await page.setViewportSize({width: 320, height: 844});
  await openCatalogue(page, {sections: ['report-scope']});
  await button(page, 'Accounts still loading').click();
  await atLargeText(page, async () => {
    const [sheet, last] = await layer(page)
      .getByRole('status')
      .evaluate((status) =>
        [[status], [...status.querySelectorAll('span')]].map((parts) =>
          Math.max(...parts.map((part) => part.getBoundingClientRect().right)),
        ),
      );
    expect(last).toBeLessThanOrEqual(sheet);
  });
});

const LAYERS: Record<string, {section: string; open: (page: Page) => Promise<void>}> = {
  'the period chooser': {
    section: 'report-scope',
    open: async (page) => {
      await button(page, 'Choose period').click();
      await layer(page).getByRole('tab', {name: 'Custom'}).click();
    },
  },
  'the account chooser': {
    section: 'report-scope',
    open: (page) => button(page, 'Choose accounts').click(),
  },
  'accounts not loaded': {
    section: 'report-scope',
    open: (page) => button(page, 'Accounts not loaded').click(),
  },
  'no accounts': {
    section: 'report-scope',
    open: (page) => button(page, 'Every account hidden').click(),
  },
  'Month by month': {
    section: 'period-bars',
    open: (page) => bars(page, 'Every state').getByRole('button', {name: 'Month by month'}).click(),
  },
};

for (const [size, viewport] of Object.entries(SIZES)) {
  for (const theme of THEMES)
    test.describe(`open on a ${size} in ${theme}`, () => {
      test.use({viewport, reducedMotion: 'reduce'});

      for (const [name, {section, open}] of Object.entries(LAYERS))
        test(`${name} meets WCAG 2.2 AA in its own font, with a hand on what works`, async ({
          page,
        }) => {
          await openCatalogue(page, {sections: [section], theme});
          await open(page);
          await expect(layer(page)).toBeVisible();
          await expectOwnFonts(layer(page));
          await expectPointers(page, {working: 2});
          await expectAccessible(page);
        });
    });

  test.describe(`open by touch on a ${size}`, () => {
    test.use({viewport, reducedMotion: 'reduce', hasTouch: true});

    for (const [name, {section, open}] of Object.entries(LAYERS))
      test(`every control of ${name} takes a press across 44 px`, async ({page}) => {
        await openCatalogue(page, {sections: [section]});
        await open(page);
        await animationsSettled(layer(page));
        await expectPressableAcross44px(layer(page));
      });
  });
}

for (const width of [1000, 1280])
  test(`at ${width}px on a touch screen, a press on the words of a text button or link, or in its room above and below them, presses it`, async ({
    browser,
  }) => {
    const page = await browser.newPage({
      viewport: {width, height: 900},
      baseURL: test.info().project.use.baseURL,
      hasTouch: true,
      isMobile: true,
    });
    await openCatalogue(page, {sections: ['buttons', 'empty', 'report-scope', 'failed-loads']});
    const pressed = () =>
      page
        .locator('[data-variant="text"], [data-notes] a, [data-sample^="link-text"]')
        .filter({visible: true})
        .evaluateAll((controls) =>
          controls.flatMap((control) => {
            control.scrollIntoView({block: 'center'});
            const box = control.getBoundingClientRect();
            const words = document.createRange();
            words.selectNodeContents(control);
            return [...words.getClientRects()].flatMap(({left, right, top, bottom}) =>
              [left + 1, right - 1].flatMap((x) =>
                [box.top + 1, top + 1, bottom - 1, box.bottom - 1].flatMap((y) => {
                  const taker = document.elementFromPoint(x, y)?.closest('a, button');
                  return taker === control
                    ? []
                    : `${control.textContent} → ${taker?.textContent ?? 'nothing'}`;
                }),
              ),
            );
          }),
        );
    expect(await pressed()).toEqual([]);
    await atLargeText(page, async () => expect(await pressed()).toEqual([]));
    await page.close();
  });

for (const theme of THEMES)
  test(`in the ${theme} theme, the list of accounts that start later or have days missing parts its two groups with a line`, async ({
    page,
  }) => {
    await openCatalogue(page, {sections: ['report-scope'], theme});
    const words = '3 accounts start later or have days missing';
    await button(page, words).click();
    const groups = page.getByRole('dialog', {name: words}).getByRole('region');
    await expect(groups).toHaveCount(2);
    await expect(groups.last()).toHaveCSS('border-top-style', 'solid');
    await expect(groups.last()).toHaveCSS('border-top-width', '1px');
    await expectAccessible(page);
  });
