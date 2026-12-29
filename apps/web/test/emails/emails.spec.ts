import {type Locator, type Page, expect} from '@playwright/test';
import {caniemail} from 'caniemail';
import {HtmlValidate} from 'html-validate';

import {expectAccessible} from '../utils/accessibility';
import {templates, test} from './rendered-emails';

const WIDTHS = {phone: 320, desktop: 1280};
const THEMES = ['light', 'dark', 'outlook dark'] as const;
const MIN_BUTTON_HEIGHT = 44;
const GMAIL_STYLE_LIMIT = 16_384;
const MESSAGE_BYTES_LIMIT = 90_000;
const TEMPLATES_WITHOUT_BUTTON = [
  'account-deleted',
  'email-change-attempt',
  'email-changed',
  'password-changed',
  'two-factor-turned-off',
  'two-factor-turned-on',
];
const TEMPLATES_WITH_COPY_LINK = ['reset-password', 'verify-new-email'];

const MAIL_APPS: Parameters<typeof caniemail>[0]['clients'] = [
  'gmail.*',
  'outlook.*',
  'apple-mail.*',
  'samsung-email.*',
  'thunderbird.macos',
  'protonmail.*',
  'gmx.desktop-webmail',
];
const ACCEPTED: Record<string, string[]> = {
  'Every element carries its light styles inline; only the dark styles and Outlook fonts need these':
    [
      '<style> element',
      '@media',
      '!important keyword',
      'Attribute selector',
      'Class selector',
      'Descendant combinator',
      'Type selector',
      'color-scheme CSS property',
      'color-scheme meta tag',
    ],
  'The table inside the body repeats its background': ['<body> element'],
  'Corners are square there': ['border-radius'],
  'Every app hides the preview line by at least one of these': [
    'display:none',
    'max-height property',
    'opacity',
    'overflow',
  ],
  'The app ignores it and the text stays readable': [
    'lang attribute',
    'role attribute',
    'word-break',
  ],
  'The app underlines links itself': ['text-decoration'],
};

const accepted = new Set(Object.values(ACCEPTED).flat());

const htmlValidate = new HtmlValidate({
  extends: ['html-validate:standard'],
  // Email clients: classic Outlook sizes and aligns tables only by the deprecated attributes.
  rules: {'no-deprecated-attr': 'off'},
});

async function showTheme(page: Page, theme: (typeof THEMES)[number]) {
  // eslint-disable-next-line no-restricted-syntax -- an email stores no theme; it follows the reader's.
  await page.emulateMedia({colorScheme: theme === 'dark' ? 'dark' : 'light'});
  await page.locator('html').evaluate((html, outlook) => {
    // Email clients: Outlook marks an email it shows in dark with these attributes, without the media query.
    for (const attribute of ['data-ogsc', 'data-ogsb']) html.toggleAttribute(attribute, outlook);
  }, theme === 'outlook dark');
}

const brightness = (element: Locator, property: 'color' | 'backgroundColor') =>
  element.evaluate((node, property) => {
    const channels = getComputedStyle(node)[property].match(/\d+/g)!.slice(0, 3);
    return channels.reduce((sum, channel) => sum + Number(channel), 0) / (3 * 255);
  }, property);

for (const template of templates) {
  test(`${template} is readable and fits at every width and theme`, async ({
    page,
    emails,
    openEmail,
  }) => {
    const logo = page.getByRole('img', {name: 'Wisp', exact: true});
    const buttons = page.locator('.email-button a');
    for (const sample of emails.samples(template)) {
      await openEmail(template, sample);
      await expect(logo).toBeVisible();
      await expect(page.getByRole('heading', {level: 1})).toBeVisible();
      await expect(buttons).toHaveCount(TEMPLATES_WITHOUT_BUTTON.includes(template) ? 0 : 1);
      for (const [device, width] of Object.entries(WIDTHS)) {
        await page.setViewportSize({width, height: 900});
        const where = `${sample} data on a ${device}`;
        const overflow = await page.evaluate(
          () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
        );
        expect(overflow, `sideways overflow, ${where}`).toBe(0);
        for (const button of await buttons.all())
          expect(
            (await button.boundingBox())!.height,
            `button height, ${where}`,
          ).toBeGreaterThanOrEqual(MIN_BUTTON_HEIGHT);
        for (const theme of THEMES) {
          await showTheme(page, theme);
          const paper = await brightness(page.locator('body'), 'backgroundColor');
          const logoText = await brightness(logo, 'color');
          expect(theme === 'light' ? paper : logoText, `${theme}, ${where}`).toBeGreaterThan(0.9);
          expect(theme === 'light' ? logoText : paper, `${theme}, ${where}`).toBeLessThan(0.2);
          await expectAccessible(page);
        }
      }
    }
  });

  test(`${template} is valid HTML that mail apps show in full`, async ({emails}) => {
    for (const sample of emails.samples(template)) {
      const html = emails.html(template, sample);

      const report = await htmlValidate.validateString(html);
      expect(
        report.results.flatMap(({messages}) =>
          messages.map(({ruleId, message, line}) => `${line}: ${message} (${ruleId})`),
        ),
      ).toEqual([]);

      const unsupported = [...caniemail({clients: MAIL_APPS, html}).issues.errors].flatMap(
        ([client, issues]) => issues.map(({title}) => ({client, title})),
      );
      expect(unsupported.filter(({title}) => !accepted.has(title))).toEqual([]);

      const styles = [...html.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)].map(([, css]) => css);
      expect(styles.join('').length).toBeLessThan(GMAIL_STYLE_LIMIT);
      expect(Buffer.byteLength(html)).toBeLessThan(MESSAGE_BYTES_LIMIT);
    }
  });
}

const copied = (page: Page, selector: string) =>
  page.locator(selector).evaluate((element) => {
    getSelection()!.selectAllChildren(element);
    return getSelection()!.toString().trim();
  });

test('only reset password and confirm new email show the full link', async ({page, openEmail}) => {
  const fullLinks: Record<string, number> = {};
  for (const template of templates) {
    await openEmail(template, 'typical');
    fullLinks[template] = await page.getByRole('link', {name: /^https?:/}).count();
  }
  expect(fullLinks).toEqual(
    Object.fromEntries(
      templates.map((template) => [template, TEMPLATES_WITH_COPY_LINK.includes(template) ? 1 : 0]),
    ),
  );
});

for (const template of TEMPLATES_WITH_COPY_LINK) {
  test(`${template} ends with the full link, which copies exactly`, async ({page, openEmail}) => {
    await page.setViewportSize({width: WIDTHS.phone, height: 900});
    await openEmail(template, 'typical');
    const address = await page.locator('.email-button a').getAttribute('href');
    expect(await copied(page, '.email-copy-link a')).toBe(address);
    await expect(page.locator('.email-message > :last-child')).toContainText(address!);
  });
}

const TITLE_WIDTHS = [320, 390, 900];
// Email clients: Georgia is wider than the serif this browser draws, so two words must fit with room to spare.
const WIDER_SERIF = 1.2;

test('no title cuts a word or leaves one alone on a line where two fit', async ({
  page,
  emails,
  openEmail,
}) => {
  const bad: string[] = [];
  for (const template of templates)
    for (const sample of emails.samples(template))
      for (const width of TITLE_WIDTHS) {
        await page.setViewportSize({width, height: 900});
        await openEmail(template, sample);
        const badly = await page.getByRole('heading', {level: 1}).evaluate((title, wider) => {
          const walker = document.createTreeWalker(title, NodeFilter.SHOW_TEXT);
          const words: {text: string; lines: number[]; width: number}[] = [];
          while (walker.nextNode())
            for (const word of walker.currentNode.textContent!.matchAll(/[^\s\u00a0]+/g)) {
              const range = document.createRange();
              range.setStart(walker.currentNode, word.index);
              range.setEnd(walker.currentNode, word.index + word[0].length);
              const pieces = [...range.getClientRects()];
              words.push({
                text: word[0],
                lines: [...new Set(pieces.map(({top}) => Math.round(top)))],
                width: pieces.reduce((sum, {width}) => sum + width, 0),
              });
            }
          const room = title.clientWidth;
          const wordsBeside = (word?: (typeof words)[number]) =>
            words.filter(({lines}) => lines.includes(word?.lines[0] ?? NaN)).length;
          const fits = (one?: (typeof words)[number], next?: (typeof words)[number]) =>
            one !== undefined && next !== undefined && (one.width + next.width) * wider < room;
          return words
            .filter((word, index) => {
              if (word.lines.length > 1) return word.width < room;
              const canSpareOne = (other?: (typeof words)[number]) => wordsBeside(other) !== 2;
              const [before, after] = [words[index - 1], words[index + 1]];
              return (
                wordsBeside(word) === 1 &&
                ((after === undefined && canSpareOne(before) && fits(before, word)) ||
                  (canSpareOne(after) && fits(word, after)))
              );
            })
            .map(({text}) => text);
        }, WIDER_SERIF);
        bad.push(...badly.map((word) => `${template}, ${sample}, ${width}px: ${word}`));
      }
  expect(bad).toEqual([]);
});

test('the sign-up code copies as six digits without a space', async ({page, openEmail}) => {
  await openEmail('welcome', 'typical');
  expect(await copied(page, '.email-code')).toBe('482913');
});
