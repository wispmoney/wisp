import type {Page} from '@playwright/test';
import type {ReportingCurrencyUpdateRequest} from '@wisp/contracts';

import {API_URL, APP_ORIGIN_HEADERS} from '../fixtures';

export function chooseCurrencyElsewhere(page: Page, currency: string) {
  return page.request.put(`${API_URL}/reporting-currency`, {
    data: {currency} satisfies ReportingCurrencyUpdateRequest,
    headers: APP_ORIGIN_HEADERS,
  });
}
