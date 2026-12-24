import type {Page} from '@playwright/test';

export function loginForm(page: Page) {
  const email = page.getByRole('textbox', {name: 'Email', exact: true});
  const password = page.getByRole('textbox', {name: 'Password', exact: true});
  const submit = page.getByRole('button', {name: 'Log in', exact: true});
  const submitWith = async (address: string, secret?: string) => {
    await email.fill(address);
    if (secret) await password.fill(secret);
    await submit.click();
  };
  return {
    heading: page.getByRole('heading', {name: 'Log in to Wisp', level: 1}),
    email,
    password,
    submit,
    forgotPassword: page.getByRole('link', {name: 'Forgot your password?'}),
    signUp: page.getByRole('link', {name: 'Sign up', exact: true}),
    help: page.getByRole('link', {name: 'Help', exact: true}),
    code: page.getByLabel('Code from your authenticator app', {exact: true}),
    codeHeading: page.getByRole('heading', {name: 'Enter your code', level: 1}),
    back: page.getByRole('button', {name: 'Back', exact: true}),
    submitWith,
    async logIn(address: string, secret?: string) {
      await page.goto('/login');
      await submitWith(address, secret);
    },
  };
}
