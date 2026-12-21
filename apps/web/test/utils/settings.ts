import type {Locator, Page} from '@playwright/test';

export const overSettings = (page: Page) =>
  page.getByRole('dialog').filter({hasNot: page.getByRole('button', {name: 'Close Settings'})});

export async function clickSwitchRowCorner(row: Locator) {
  const box = (await row.boundingBox())!;
  await row.click({position: {x: 4, y: box.height - 6}});
}

export const tokensSection = (page: Page) =>
  page.getByRole('region', {name: 'Access tokens', exact: true});

export const connectSteps = (page: Page) => page.getByRole('region', {name: 'Connect an AI tool'});

export function tokenRequests(page: Page) {
  const requests: string[] = [];
  page.on('request', (request) => {
    if (new URL(request.url()).pathname.startsWith('/personal-access-tokens'))
      requests.push(request.method());
  });
  return requests;
}
