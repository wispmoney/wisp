import {faker} from '@faker-js/faker';
import type {Page} from '@playwright/test';

import {EmailUtils} from '../utils/email-utils';

export function signupForm(page: Page) {
  const email = page.getByRole('textbox', {name: 'Email', exact: true});
  const password = page.getByRole('textbox', {name: 'Password', exact: true});
  const submit = page.getByRole('button', {name: 'Create account', exact: true});
  return {
    email,
    password,
    submit,
    logIn: page.getByRole('link', {name: 'Log in', exact: true}),
    async signUp({
      email: address = EmailUtils.uniqueAddress(),
      password: secret = faker.internet.password(),
    } = {}) {
      await email.fill(address);
      await password.fill(secret);
      await submit.click();
      return address;
    },
  };
}
