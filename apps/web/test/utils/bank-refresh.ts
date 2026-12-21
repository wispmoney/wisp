import type {Page, Request, Route} from '@playwright/test';
import type {BankConnection} from '@wisp/contracts';

import {fulfillJson, routeBankConnectionsApi} from './api-mocks';

type ConnectionChange = (connection: BankConnection) => Partial<BankConnection>;

export async function watchConnections(page: Page) {
  const watch: {reads: number; change: ConnectionChange | null} = {reads: 0, change: null};
  await routeBankConnectionsApi(page, async (route) => {
    watch.reads++;
    const change = watch.change;
    if (!change) return route.fallback();
    const response = await route.fetch();
    const connections = (await response.json()) as BankConnection[];
    await fulfillJson<BankConnection[]>(
      route,
      connections.map((connection) => ({...connection, ...change(connection)})),
      response,
    );
  });
  return watch;
}

export const refreshedConnection = (route: Route) =>
  new URL(route.request().url()).pathname.split('/')[2];

export function reopenTab(page: Page) {
  return page.evaluate(() => {
    for (const value of ['hidden', 'visible']) {
      Object.defineProperty(document, 'visibilityState', {value, configurable: true});
      window.dispatchEvent(new Event('visibilitychange'));
    }
  });
}

export function nextFrames(page: Page) {
  return page.evaluate(
    () =>
      new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
      ),
  );
}

export function openApiReads(page: Page, apiUrl: string) {
  const open = new Set<Request>();
  page.on('request', (request) => {
    if (request.url().startsWith(apiUrl)) open.add(request);
  });
  const done = (request: Request) => open.delete(request);
  page.on('requestfinished', done);
  page.on('requestfailed', done);
  return () => open.size;
}
