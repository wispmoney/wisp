import {type Locator, type Page, expect} from '@playwright/test';
import type {ErrorResponse} from '@wisp/contracts';

import {errorReply} from './api-mocks';
import {EmailUtils} from './email-utils';
import {animationsSettled, watchPlaces} from './layout';
import {countAfterToasts, toasts} from './toasts';

export async function resetLinkFor(address: string) {
  const link = () => EmailUtils.getResetPasswordLink(address);
  await expect.poll(link).not.toBe('');
  return link();
}

export const failureAtButton = (page: Page, text: string) =>
  page.getByRole('alert').filter({hasText: text});

export async function expectSaidOnce(page: Page, said: Locator) {
  await expect(said).toBeVisible();
  expect(await countAfterToasts(page, said)).toBe(1);
  expect(await countAfterToasts(page, toasts(page))).toBe(0);
}

export const RESEND = /^(Resend email|Sending…|Link sent|Resend in \d+s)$/;

export async function expectResent(resend: Locator) {
  const sent = 'Link sent';
  await expect(resend).toHaveAccessibleName(sent);
  await expect(resend.locator('svg')).toBeVisible();
  await expect(resend.page().getByRole('status').filter({hasText: sent})).toBeAttached();
  await expect(resend).toHaveAccessibleName(/^Resend in 5\ds$/);
  await expect(resend).toBeDisabled();
  await expect(resend).toBeFocused();
}

type Send = {
  url: string;
  send: () => Promise<void>;
  button: Locator;
  message: string;
  fields: Locator[];
};

export async function expectUnrecognizedFailures(
  page: Page,
  {url, send, button, message, fields}: Send,
  refusal = message,
) {
  const typed = await Promise.all(fields.map((field) => field.inputValue()));
  await animationsSettled(page.locator('main'));
  const places = await watchPlaces(page.locator('h1'), page.locator('main :is(input, button, a)'));
  const answers: {status: number; said: string}[] = [
    {status: 500, said: message},
    {status: 403, said: refusal},
  ];
  for (const {status, said} of answers) {
    await errorReply(page, url, {
      method: 'POST',
      times: 1,
      status,
      body: {statusCode: status, message: 'Example refusal'} satisfies ErrorResponse,
    });
    await send();
    const line = page.getByRole(said === message ? 'alert' : 'status').filter({hasText: said});
    await expectSaidOnce(page, line);
    await expect(button).toBeEnabled();
    for (const [index, field] of fields.entries()) await expect(field).toHaveValue(typed[index]);
  }
  const steady = await places();
  expect(steady.length).toBeGreaterThan(0);
  return steady;
}
