import type {Page} from '@playwright/test';

import {RESEND} from '../utils/access-pages';

export function verifyEmailForm(page: Page) {
  const code = page.getByRole('textbox', {name: '6-digit verification code'});
  const password = page.getByRole('textbox', {name: 'Password', exact: true});
  const verify = page.getByRole('button', {name: 'Verify email'});
  return {
    heading: page.getByRole('heading', {name: 'Check your email', level: 1}),
    code,
    password,
    verify,
    sentTo: (address: string) => page.getByRole('main').getByText(address, {exact: true}),
    resend: page.getByRole('button', {name: RESEND}),
    signUpAgain: page.getByRole('button', {name: 'Sign up again'}),
    signUpAgainLink: page.getByRole('link', {name: 'Sign up again'}),
    async enterCode(value: string) {
      await code.fill(value);
      await verify.click();
    },
    async enterPassword(value: string) {
      await password.fill(value);
      await verify.click();
    },
  };
}
