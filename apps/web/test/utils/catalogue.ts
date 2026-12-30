import {type Page, expect} from '@playwright/test';
import {readFileSync, readdirSync} from 'node:fs';
import {join} from 'node:path';

type Options = {
  sections?: readonly string[];
  onlyHeadings?: boolean;
  theme?: 'light' | 'dark';
};

const LAST_SECTION = 'notices';
const SOURCES = join(import.meta.dirname, '../../src/catalogue');

export const CATALOGUE_SECTIONS = readdirSync(SOURCES)
  .sort()
  .flatMap((file) =>
    [...readFileSync(join(SOURCES, file), 'utf8').matchAll(/<Chapter\s+id='([^']+)'/g)].map(
      ([, id]) => id,
    ),
  );

export const sectionsBy = (size: number) =>
  Array.from({length: Math.ceil(CATALOGUE_SECTIONS.length / size)}, (_, at) =>
    CATALOGUE_SECTIONS.slice(at * size, (at + 1) * size),
  );

export async function openCatalogue(
  page: Page,
  {sections, onlyHeadings, theme = 'light'}: Options = {},
) {
  const only = sections ? `&section=${sections.join()}` : '';
  await page.goto(`/catalogue.html?theme=${theme}${only}${onlyHeadings ? '&headings' : ''}`);
  const unknown = page.getByText('The catalogue has no section');
  await page.locator('section > h2').or(unknown).first().waitFor();
  await expect(unknown).toBeHidden();
  for (const id of sections ?? [LAST_SECTION])
    await expect(page.locator(`section > h2[id="${id}"]`)).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
}
