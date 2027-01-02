import type {Page, Request} from '@playwright/test';

/** TanStack Query: a read that fails is tried three more times. */
export const READ_TRIES = 4;

/** TanStack Query: coming back online reads the shown data again. */
export async function reconnect(page: Page) {
  await page.context().setOffline(true);
  await page.context().setOffline(false);
}

export function spendingMonthOf(request: Request) {
  const {pathname, searchParams} = new URL(request.url());
  if (!pathname.endsWith('/bank-transactions/spending-pace')) return undefined;
  return searchParams.get('scope[period]')?.slice(0, 7) ?? 'running';
}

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
