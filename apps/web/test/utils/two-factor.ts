import {type APIRequestContext, expect} from '@playwright/test';
import type {TwoFactorEnableRequest, TwoFactorSetup, TwoFactorSetupRequest} from '@wisp/contracts';
import {Secret, TOTP} from 'otpauth';

import {API_URL, APP_ORIGIN_HEADERS} from '../fixtures';

export function authenticatorCode(secret: string, stepsAhead = 0): string {
  return new TOTP({secret: Secret.fromBase32(secret)}).generate({
    timestamp: Date.now() + stepsAhead * 30_000,
  });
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
