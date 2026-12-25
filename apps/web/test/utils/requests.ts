import type {Page} from '@playwright/test';

/** TanStack Query: a read that fails is tried three more times. */
export const READ_TRIES = 4;

export function recordQueries(
  page: Page,
  path: RegExp,
  when: (query: URLSearchParams) => boolean = () => true,
) {
  const queries: URLSearchParams[] = [];
  page.on('request', (request) => {
    const url = new URL(request.url());
    if (
      ['fetch', 'xhr'].includes(request.resourceType()) &&
      path.test(url.pathname) &&
      when(url.searchParams)
    )
      queries.push(url.searchParams);
  });
  return {
    all: queries,
    last: () => queries[queries.length - 1],
    clear: () => queries.splice(0),
  };
}
