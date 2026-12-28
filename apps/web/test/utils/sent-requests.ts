import type {Page, Request} from '@playwright/test';

import {API_URL} from '../fixtures';

export function sent(page: Page, method: string, path: RegExp) {
  const bodies: unknown[] = [];
  page.on('request', (request: Request) => {
    const url = new URL(request.url());
    if (url.origin === API_URL && request.method() === method && path.test(url.pathname))
      bodies.push(request.postDataJSON());
  });
  return bodies;
}
