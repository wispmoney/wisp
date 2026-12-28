import type {Page} from '@playwright/test';

type Kept = {
  getMutationCache: () => {getAll: () => {state: unknown}[]};
  getQueryCache: () => {getAll: () => {state: unknown}[]};
};
type Fiber = {memoizedProps: {client?: Kept} | null; child: Fiber | null};

export const keptRequests = (page: Page) =>
  page.evaluate(() => {
    const root = document.getElementById('root')!;
    const key = Object.keys(root).find((name) => name.startsWith('__reactContainer$'))!;
    let fiber: Fiber | null = (root as unknown as Record<string, Fiber>)[key];
    while (fiber && !fiber.memoizedProps?.client?.getMutationCache) fiber = fiber.child;
    const client = fiber!.memoizedProps!.client!;
    const states = [...client.getMutationCache().getAll(), ...client.getQueryCache().getAll()];
    return JSON.stringify(states.map(({state}) => state));
  });
