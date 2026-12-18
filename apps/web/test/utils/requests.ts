import type {Page} from '@playwright/test';

export function recordQueries(page: Page, path: RegExp) {
  const queries: URLSearchParams[] = [];
  page.on('request', (request) => {
    const url = new URL(request.url());
    if (['fetch', 'xhr'].includes(request.resourceType()) && path.test(url.pathname))
      queries.push(url.searchParams);
  });
  return {
    all: queries,
    last: () => queries[queries.length - 1],
    clear: () => queries.splice(0),
  };
}

export const holdRequests = async (page: Page, url: string | RegExp) => {
  let release!: () => void;
  const held = new Promise<void>((resolve) => (release = resolve));
  await page.route(url, async (route) => {
    await held;
    await route.fallback();
  });
  return release;
};
