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
