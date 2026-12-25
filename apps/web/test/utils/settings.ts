import type {Locator, Page} from '@playwright/test';

import {expect} from '../fixtures';
import {countAfterToasts} from './toasts';

export const overSettings = (page: Page) =>
  page.getByRole('dialog').filter({
    hasNot: page.getByRole('button', {name: 'Close Settings', includeHidden: true}),
  });

export async function clickSwitchRowCorner(row: Locator) {
  const box = (await row.boundingBox())!;
  await row.click({position: {x: 4, y: box.height - 6}});
}

export function tokenRequests(page: Page) {
  const requests: string[] = [];
  page.on('request', (request) => {
    if (new URL(request.url()).pathname.startsWith('/personal-access-tokens'))
      requests.push(request.method());
  });
  return requests;
}

export async function expectAskedAgain(field: Locator, message: string) {
  await expect(field).toBeFocused();
  await expect(field).toHaveAttribute('aria-invalid', 'true');
  await expect(field).toHaveAccessibleDescription(message);
  const page = field.page();
  expect(await countAfterToasts(page, page.getByText(message, {exact: true}))).toBe(1);
  const {selected, value} = await field.evaluate((input: HTMLInputElement) => ({
    selected: input.value.slice(input.selectionStart ?? 0, input.selectionEnd ?? 0),
    value: input.value,
  }));
  expect(selected).not.toBe('');
  expect(selected).toBe(value);
}
