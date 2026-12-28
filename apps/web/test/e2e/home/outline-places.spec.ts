import type {Page} from '@playwright/test';

import {HOME_NOW, standingOutHome} from '../../data/home-bank-data.data';
import {worstConnections} from '../../data/home-worst-case.data';
import {expect, test} from '../../fixtures';
import {transformBankConnections} from '../../utils/api-mocks';
import {expectLoaded, layoutShifts} from '../../utils/layout';

test.use({serviceWorkers: 'block', timezoneId: 'Europe/Amsterdam'});

const PAGES = {
  '/': {
    headings: [
      'Spending',
      'By category',
      'Stands out this month',
      'Coming up',
      'Latest transactions',
    ],
    parts: ['[data-opener-part=spending] [data-chart-labels]'],
  },
  '/trends': {
    headings: ['By category'],
    parts: ['[data-opener-part=report] [data-chart-labels]'],
  },
  '/upcoming': {headings: ['Mon', 'Sun'], parts: ['[role=group]:has(> [data-day])']},
  '/transactions': {
    headings: [],
    parts: ['[aria-label="Search transactions"]', '[data-group-heading]'],
  },
  '/accounts': {
    headings: ['Total balance'],
    parts: ['[aria-label="Balance range"]'],
  },
} as const;

type Places = Record<string, Partial<Record<'x' | 'y' | 'width' | 'height', number>> | null>;

const placesOf = (
  page: Page,
  {headings, parts}: (typeof PAGES)[keyof typeof PAGES],
): Promise<Places> =>
  page.getByRole('main').evaluate(
    (main, {headings, parts}) => {
      const title = main.querySelector('h1')!.getBoundingClientRect();
      const message = main.querySelector('[data-message-place]')!.getBoundingClientRect();
      const folded = title.y + message.height;
      const place = (element: Element | undefined | null) => {
        if (!element) return null;
        const {x, y, width, height} = element.getBoundingClientRect();
        const above = message.bottom <= y ? folded : title.y;
        return {x: x - title.x, y: y - above, width, height};
      };
      const named = (text: string) =>
        [...main.querySelectorAll('h2, h3, p, span, div')].find(
          (element) => element.textContent === text && element.getBoundingClientRect().width > 0,
        );
      const places: Places = Object.fromEntries([
        ...headings.map((text) => [text, {x: place(named(text))?.x}] as const),
        ...parts.map((part) => [part, place(main.querySelector(part))] as const),
      ]);
      return places;
    },
    {headings: [...headings], parts: [...parts]},
  );

const strengthsOf = (page: Page, parts: string) =>
  page.locator('[data-outline]').evaluateAll((outlines, parts) => {
    const strength = (element: Element | null): number =>
      element ? Number(getComputedStyle(element).opacity) * strength(element.parentElement) : 1;
    const found = outlines.flatMap((outline) => [...outline.querySelectorAll(parts)]);
    return [...new Set(found.filter((part) => part.checkVisibility()).map(strength))];
  }, parts);

for (const [path, marks] of Object.entries(PAGES))
  for (const width of [390, 1440])
    test(`at ${width}px, the outline of ${path} while a new bank sends its transactions dims only its controls and has its parts where the loaded page has them`, async ({
      page,
      bankData,
    }) => {
      await page.setViewportSize({width, height: 900});
      await page.clock.setFixedTime(HOME_NOW);
      let isArriving = true;
      await transformBankConnections(page, (all) =>
        isArriving
          ? worstConnections()
              .slice(-1)
              .map((one) => ({
                ...one,
                createdAt: HOME_NOW.toISOString(),
                lastSyncedAt: null,
                lastSuccessfulSyncAt: null,
                syncStatus: 'RUNNING',
                bankAccounts: one.bankAccounts.map((account) => ({
                  ...account,
                  currentBalanceAmount: null,
                })),
              }))
          : all,
      );
      await page.goto(path);
      await expect(page.locator('[data-outline]').first()).toBeVisible();
      const outlined = await placesOf(page, marks);
      expect(Object.values(outlined)).not.toContain(null);
      expect(await strengthsOf(page, ':is(a, button, input):not(li *)')).toEqual([0.5]);
      expect(await strengthsOf(page, '.outline-shape, .word-bone')).not.toContain(0.5);
      await bankData(standingOutHome());
      isArriving = false;
      await page.reload();
      await expect(page.locator('[data-outline]')).toHaveCount(0);
      await expectLoaded(page.getByRole('main'));
      expect(layoutShifts(outlined, await placesOf(page, marks))).toEqual([]);
    });
