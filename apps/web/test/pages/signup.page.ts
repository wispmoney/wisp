import {faker} from '@faker-js/faker';
import {Locator, Page, expect} from '@playwright/test';

export class SignupPage {
  readonly page: Page;
  readonly emailInput: Locator;
  readonly passwordInput: Locator;
  readonly submitButton: Locator;
  readonly emailInvalidError: Locator;
  readonly emailAlreadyInUseError: Locator;
  readonly requiredError: Locator;
  readonly disposableEmailError: Locator;
  readonly pausedMessage: Locator;
  readonly termsLink: Locator;
  readonly privacyLink: Locator;
  readonly passwordTooShortError: Locator;
  readonly passwordTooLongError: Locator;
  readonly loginLink: Locator;

  constructor(page: Page) {
    this.page = page;
    this.emailInput = page.getByTestId('signup-email-input');
    this.passwordInput = page.getByTestId('password-input');
    this.submitButton = page.getByTestId('signup-submit');
    this.requiredError = page.getByText('Required');
    this.emailInvalidError = page.getByText('Please enter a valid email address.');
    this.emailAlreadyInUseError = page.getByText('This email is already in use');
    this.disposableEmailError = page.getByText(
      "This looks like a disposable email address. Sign up with an address you'll keep.",
    );
    this.pausedMessage = page.getByText('Sign-ups are paused for today. Try again tomorrow.');
    this.termsLink = page.getByRole('link', {name: 'Terms'});
    this.privacyLink = page.getByRole('link', {name: 'Privacy notice'});
    this.passwordTooShortError = page.getByText('Too short. Must be at least 8 characters.');
    this.passwordTooLongError = page.getByText('Use 255 characters or fewer.');
    this.loginLink = page.getByTestId('login-link');
  }

  async navigate(search = '') {
    await this.page.goto(`/signup${search}`);
  }

  async fillAndSubmitForm(password = faker.internet.password(), email = faker.internet.email()) {
    await this.emailInput.fill(email);
    await this.passwordInput.fill(password);

    await expect(this.emailInput).toHaveValue(email);
    await expect(this.passwordInput).toHaveValue(password);
    await this.submitButton.click();

    return email;
  }
}
