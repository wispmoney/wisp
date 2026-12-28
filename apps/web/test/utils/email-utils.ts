import {randomUUID} from 'node:crypto';
import {loadEnv} from 'vite';

type Message = {
  ID: string;
  To: {Address: string}[];
};

export class EmailUtils {
  static readonly EMAIL_UI_URL = loadEnv('development', process.cwd(), '').VITE_EMAIL_UI_URL;

  static uniqueAddress() {
    return `Test-${randomUUID()}@example.com`;
  }

  static async findEmailByRecipient(
    recipientEmail: string,
    retries: number = 10,
    delayMs: number = 200,
  ) {
    while (retries > 0) {
      const messages = await this._fetchMessages(recipientEmail);
      const email = messages.find((msg) => this._hasRecipient(msg, recipientEmail));

      if (email) {
        const res = await fetch(`${this.EMAIL_UI_URL}/api/v1/message/${email.ID}`);
        const fullEmail = (await res.json()) as {Text: string};
        return fullEmail;
      }

      retries--;
      if (retries > 0) await this._sleep(delayMs);
    }
  }

  static async countEmailsByRecipient(
    recipientEmail: string,
    expectedCount: number,
    retries: number = 20,
    delayMs: number = 200,
  ) {
    let lastKnownCount = 0;
    for (let i = 0; i < retries; i++) {
      const messages = await this._fetchMessages(recipientEmail);
      const currentCount = messages.filter((msg) => this._hasRecipient(msg, recipientEmail)).length;

      lastKnownCount = currentCount;
      if (currentCount === expectedCount) {
        return currentCount;
      }

      if (i < retries - 1) {
        await this._sleep(delayMs);
      }
    }
    return lastKnownCount;
  }

  static async getVerificationCode(recipientEmail: string) {
    const message = await this.findEmailByRecipient(recipientEmail);
    return this.extractCode(message?.Text);
  }

  static async getComputerLink(recipientEmail: string) {
    for (let tries = 0; tries < 20; tries++) {
      const message = await this.findEmailByRecipient(recipientEmail);
      const link = message?.Text.match(
        /https?:\/\/[^\s"'<>)]*\/add-data\?step=file[^\s"'<>)]*/,
      )?.[0];
      if (link) return link;
      await this._sleep();
    }
    return '';
  }

  static extractOnboardingVerifyEmailLink(body?: string) {
    if (!body) return '';
    const linkRegex =
      /\(\s*((?:https?:\/\/)[^\s)]+\/verify-email\?email=[^&"]+&code=\d{6}[^\s)]*)\s*\)/i;
    const match = body.match(linkRegex);
    return match ? match[1] : '';
  }

  static extractEmailChangeLink(body?: string) {
    return this._extractTokenLink('verify-email-change', body);
  }

  static extractResetPasswordLink(body?: string) {
    return this._extractTokenLink('reset-password', body);
  }

  private static _extractTokenLink(path: string, body?: string) {
    if (!body) return '';
    const linkRegex = new RegExp(
      `(https?:\\/\\/[^\\s"'<>]*\\/${path}\\?email=[^&"\\s<>]+&token=[0-9a-fA-F]{8}-(?:[0-9a-fA-F]{4}-){3}[0-9a-fA-F]{12}[^\\s"'<>]*)`,
      'i',
    );
    const match = body.match(linkRegex);
    return match ? match[1] : '';
  }

  static async getResetPasswordLink(recipientEmail: string) {
    const message = await this.findEmailByRecipient(recipientEmail);
    return this.extractResetPasswordLink(message?.Text);
  }

  static extractCode(body?: string) {
    if (!body) return '';
    const match = body.match(/^(\d{6})\s*$/m);
    return match ? match[1] : '';
  }

  private static async _fetchMessages(recipientEmail: string) {
    const query = new URLSearchParams({query: `to:"${recipientEmail}"`});
    const res = await fetch(`${this.EMAIL_UI_URL}/api/v1/search?${query}`);
    const data = (await res.json()) as {messages: Message[]};
    return data.messages;
  }

  private static _hasRecipient(message: Message, recipientEmail: string) {
    const normalizedRecipient = recipientEmail.toLowerCase();
    return message.To.some((recipient) => recipient.Address.toLowerCase() === normalizedRecipient);
  }

  private static _sleep(ms: number = 250) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }
}
