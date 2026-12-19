import type {PlaywrightWorkerArgs} from '@playwright/test';

import {API_URL, APP_ORIGIN_HEADERS, type TestAccount, logIn} from '../fixtures';

export const OTHER_DEVICE = 'Firefox on Linux';

export async function logInOnOtherDevice(
  playwright: PlaywrightWorkerArgs['playwright'],
  account: TestAccount,
) {
  const device = await playwright.request.newContext({
    baseURL: API_URL,
    extraHTTPHeaders: APP_ORIGIN_HEADERS,
    userAgent: 'Mozilla/5.0 (X11; Linux x86_64; rv:128.0) Gecko/20100101 Firefox/128.0',
  });
  await logIn(device, account);
  return device;
}
