import type {Page} from '@playwright/test';
import type {BankTransaction, BankTransactionNoteUpdate} from '@wisp/contracts';

import {API_URL, APP_ORIGIN_HEADERS, expect} from '../fixtures';

export async function savedNote(page: Page, id: string) {
  const reply = await page.request.get(`${API_URL}/bank-transactions/${id}`);
  return ((await reply.json()) as BankTransaction).note;
}

export async function noteFromAnotherDevice(page: Page, id: string, note: string) {
  const reply = await page.request.patch(`${API_URL}/bank-transactions/${id}/note`, {
    headers: APP_ORIGIN_HEADERS,
    data: {note} satisfies BankTransactionNoteUpdate,
  });
  expect(reply.ok()).toBe(true);
}

export function recordNoteSaves(page: Page, id: string) {
  const saves: unknown[] = [];
  page.on('request', (request) => {
    if (request.method() === 'PATCH' && request.url().endsWith(`/${id}/note`))
      saves.push(request.postDataJSON());
  });
  return saves;
}
