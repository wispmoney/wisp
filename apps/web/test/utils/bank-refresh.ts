import type {Page, Route} from '@playwright/test';
import type {BankConnection} from '@wisp/contracts';

import {routeBankConnectionsApi} from './api-mocks';

type ConnectionChange = (connection: BankConnection) => Partial<BankConnection>;

export async function watchConnections(page: Page) {
  const watch: {reads: number; change: ConnectionChange | null} = {reads: 0, change: null};
  await routeBankConnectionsApi(page, async (route) => {
    watch.reads++;
    const change = watch.change;
    if (!change) return route.fallback();
    const response = await route.fetch();
    const connections = (await response.json()) as BankConnection[];
    await route.fulfill({
      response,
      json: connections.map((connection) => ({...connection, ...change(connection)})),
    });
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
