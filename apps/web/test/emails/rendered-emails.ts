import {test as base} from '@playwright/test';
import {execFileSync} from 'node:child_process';
import {existsSync, readFileSync, readdirSync} from 'node:fs';
import {resolve} from 'node:path';

const API = resolve(import.meta.dirname, '../../../api');
const TEMPLATES = `${API}/src/app/core/email/templates`;
const RENDERED = `${API}/rendered-emails`;
const HEADER_IMAGE = resolve(import.meta.dirname, '../../public/email-header.png');
const ADDRESS = 'https://emails.example.test';

export const templates = readdirSync(TEMPLATES)
  .filter((file) => file.endsWith('.hbs'))
  .map((file) => file.replace('.hbs', ''));

export type Sample = 'typical' | 'long' | 'bare';

const fileOf = (template: string, sample: Sample) => `${RENDERED}/${template}.${sample}.html`;

type Emails = {
  samples: (template: string) => Sample[];
  html: (template: string, sample: Sample) => string;
};

export const test = base.extend<
  {openEmail: (template: string, sample: Sample) => Promise<void>},
  {emails: Emails}
>({
  emails: [
    async ({}, provide) => {
      // docs/ci-and-images.md, "What each job covers": CI renders the emails with the API image before Playwright starts.
      if (!process.env.CI)
        execFileSync('npm', ['run', 'emails:render'], {
          cwd: API,
          stdio: ['ignore', 'ignore', 'inherit'],
        });
      await provide({
        samples: (template) => [
          'typical',
          'long',
          ...(existsSync(fileOf(template, 'bare')) ? (['bare'] as const) : []),
        ],
        html: (template, sample) => {
          const file = fileOf(template, sample);
          if (!existsSync(file))
            throw new Error(
              `${template} has no sample data: add it to apps/api/scripts/email-samples.ts`,
            );
          return readFileSync(file, 'utf8');
        },
      });
    },
    {scope: 'worker', timeout: 120_000},
  ],
  openEmail: async ({page, emails}, provide) => {
    await page.route('**/*', (route) => route.abort());
    await page.route('**/email-header.png', (route) => route.fulfill({path: HEADER_IMAGE}));
    await provide(async (template, sample) => {
      const address = `${ADDRESS}/${template}/${sample}`;
      const body = emails.html(template, sample);
      await page.route(address, (route) => route.fulfill({contentType: 'text/html', body}));
      await page.goto(address);
    });
  },
});
