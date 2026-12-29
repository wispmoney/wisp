import {type APIRequestContext, type Locator, expect} from '@playwright/test';
import type {
  TwoFactorDisableRequest,
  TwoFactorEnableRequest,
  TwoFactorSetup,
  TwoFactorSetupRequest,
} from '@wisp/contracts';
import {Secret, TOTP} from 'otpauth';

import {API_URL, APP_ORIGIN_HEADERS} from '../fixtures';

export function authenticatorCode(secret: string, stepsAhead = 0): string {
  return new TOTP({secret: Secret.fromBase32(secret)}).generate({
    timestamp: Date.now() + stepsAhead * 30_000,
  });
}

export const setupKey = (form: Locator) =>
  form.getByRole('group', {name: 'Setup key'}).getByText(/^[A-Z2-7]{32}$/);

export async function enterAuthenticatorCode(form: Locator) {
  const code = authenticatorCode((await setupKey(form).textContent())!);
  await form.getByLabel('6-digit code', {exact: true}).fill(code);
}

export async function turnOnThroughApi(request: APIRequestContext, password: string) {
  const setup = await request.post(`${API_URL}/auth/two-factor/setup`, {
    data: {password} satisfies TwoFactorSetupRequest,
    headers: APP_ORIGIN_HEADERS,
  });
  const {secret} = (await setup.json()) as TwoFactorSetup;
  const enabled = await request.post(`${API_URL}/auth/two-factor/enable`, {
    data: {code: authenticatorCode(secret)} satisfies TwoFactorEnableRequest,
    headers: APP_ORIGIN_HEADERS,
  });
  expect(enabled.ok()).toBe(true);
  return secret;
}

export async function endOpenSetup(request: APIRequestContext, password: string) {
  const secret = await turnOnThroughApi(request, password);
  const disabled = await request.post(`${API_URL}/auth/two-factor/disable`, {
    data: {
      password,
      twoFactorCode: authenticatorCode(secret, 1),
    } satisfies TwoFactorDisableRequest,
    headers: APP_ORIGIN_HEADERS,
  });
  expect(disabled.ok()).toBe(true);
}

export async function expectOnlyDone(form: Locator) {
  await expect(form.getByText('Already on. For backup codes, turn it off, then on.')).toBeVisible();
  const done = form.getByRole('button', {name: 'Done', exact: true});
  await expect(done).toBeFocused();
  await expect(form.getByRole('button')).toHaveText(['', 'Done']);
  await expect(form.getByRole('textbox')).toHaveCount(0);
}
