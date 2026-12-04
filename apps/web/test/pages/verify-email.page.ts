import {Locator, Page, expect} from '@playwright/test';

export class VerifyEmailPage {
  readonly page: Page;
  readonly inputOtp: Locator;
  readonly passwordInput: Locator;
  readonly verifyCodeButton: Locator;
  readonly sentToEmail: Locator;
  readonly pageTitle: Locator;
  readonly signUpAgainButton: Locator;
  readonly signUpAgainLink: Locator;
  readonly invalidOrExpiredCodeError: Locator;
  readonly wrongCodeOrPasswordError: Locator;
  readonly confirmFailedError: Locator;
  readonly invalidLinkToastTitle: Locator;
  readonly emailAlreadyVerifiedToast: Locator;
  readonly resendSuccessToastTitle: Locator;
  readonly resendCodeButton: Locator;
  readonly resendFailedError: Locator;

  constructor(page: Page) {
    this.page = page;
    this.inputOtp = page.getByTestId('input-otp');
    this.passwordInput = page.locator('#verify-password');
    this.verifyCodeButton = page.getByTestId('verify-button');
    this.sentToEmail = page.getByTestId('verify-email-address');
    this.pageTitle = page.getByText('Check your email');
    this.signUpAgainButton = page.getByTestId('sign-up-again-button');
    this.signUpAgainLink = page.getByTestId('sign-up-again-link');
    this.invalidOrExpiredCodeError = page.getByText('This code is invalid or has expired.');
    this.wrongCodeOrPasswordError = page.getByText(
      'The code or password is wrong, or the code has expired.',
    );
    this.confirmFailedError = page.getByText("Couldn't confirm your email. Try again.");
    this.invalidLinkToastTitle = page.getByText('Invalid verification link');
    this.emailAlreadyVerifiedToast = page.getByText('Your email has already been verified');
    this.resendSuccessToastTitle = page.getByText('New verification email sent');
    this.resendCodeButton = page.getByTestId('resend-code-button');
    this.resendFailedError = page.getByText("Couldn't send a new verification email. Try again.");
  }

  async navigate() {
    await this.page.goto('/verify-email');
  }

  async expectToBeOnPage() {
    const url = /.*\/verify-email/;
    await this.page.waitForURL(url);
    await expect(this.page).toHaveURL(url);
    await expect(this.pageTitle).toBeVisible();
  }

  async inputCodeAndSubmit(code: string) {
    await this.inputOtp.fill(code);
    await this.verifyCodeButton.click();
  }

  /** For a tab that doesn't hold the sign-up password: after a reload, or from the emailed link. */
  async inputPasswordAndSubmit(password: string) {
    await this.passwordInput.fill(password);
    await this.verifyCodeButton.click();
  }
}
