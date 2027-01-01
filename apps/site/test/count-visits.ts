import type {Page} from '@playwright/test';

export const UMAMI_SCRIPT = 'https://cloud.umami.is/script.js';
export const UMAMI_COUNT = 'https://gateway.umami.is/api/send';

export async function countVisits(page: Page) {
  const outside: string[] = [];
  await page.route(
    (url) => url.hostname !== 'localhost',
    async (route) => {
      const address = route.request().url();
      outside.push(address);
      if (address === UMAMI_SCRIPT)
        return route.fulfill({
          contentType: 'application/javascript',
          body: `fetch('${UMAMI_COUNT}', {method: 'POST', body: document.currentScript.dataset.websiteId})`,
        });
      return route.fulfill({headers: {'access-control-allow-origin': '*'}, body: '{}'});
    },
  );
  return outside;
}
