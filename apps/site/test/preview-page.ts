import {type FrameLocator, type Page, expect} from '@playwright/test';

import {countVisits} from './count-visits';

export const ANSWERS = 'https://app.wispmoney.com/api/example-answers';
const API = process.env.EXAMPLE_API ?? `http://localhost:${process.env.WISP_E2E_API_PORT ?? 3000}`;

const BUILT_SHOP = 'Little Owl Coffee';
export const TODAYS_SHOP = 'Little Owl Coffee, as answered today';

type Answers = 'complete' | 'incomplete' | 'none';
const FIRST_MONTH_OF_THE_TREND = /(balance-trend\?[^"]*&from=)\d{4}/;

const answerFromTheApi = (page: Page, answers: Answers) =>
  page.route(ANSWERS, async (route) => {
    if (answers === 'none') return route.abort();
    const response = await route.fetch({url: `${API}/example-answers`});
    const body = (await response.text()).replaceAll(BUILT_SHOP, TODAYS_SHOP);
    return route.fulfill({
      response,
      body: answers === 'complete' ? body : body.replace(FIRST_MONTH_OF_THE_TREND, '$11999'),
    });
  });

export async function openHomepage(
  page: Page,
  {
    answers = 'complete',
    waitUntil = 'load',
  }: {answers?: Answers; waitUntil?: 'load' | 'commit'} = {},
) {
  const outside = await countVisits(page);
  await answerFromTheApi(page, answers);
  const asked: string[] = [];
  page.on('request', (request) => asked.push(`${request.method()} ${request.url()}`));
  const problems: string[] = [];
  page.on('pageerror', ({message}) => problems.push(message));
  page.on('console', (message) => {
    if (message.type() === 'error' && message.location().url !== ANSWERS)
      problems.push(message.text());
  });
  await page.goto('/', {waitUntil});
  return {
    place: page.locator('[data-app-preview]'),
    frame: page.frameLocator('iframe[title="Wisp with an example account"]'),
    outside,
    asked,
    problems,
  };
}

export const whenReady = (page: Page) =>
  expect(page.locator('[data-app-preview][data-ready]')).toBeAttached({timeout: 20_000});

export const FAILED = /couldn.t|went wrong/i;
export const HINT = 'Try the demo to use it';
export const hintIn = (frame: FrameLocator) => frame.getByText(HINT);
